// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { savedCharacters, useBuildLibrary } from './library'
import { newBuild } from './model'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

function failNextWrite() {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
}

it('keeps independent changes to the same character even before storage events arrive', () => {
  const a = renderHook(useBuildLibrary).result
  const b = renderHook(useBuildLibrary).result
  act(() => {
    a.current.save({ ...a.current.build, abilities: { ...a.current.build.abilities, Strength: 9 } })
  })
  act(() => {
    b.current.save({ ...b.current.build, name: 'Fighter' })
  })
  expect(savedCharacters()).toHaveLength(1)
  expect(savedCharacters()[0].build).toMatchObject({ name: 'Fighter', abilities: { Strength: 9 } })
})

it('preserves both versions and explains overlapping edits', () => {
  const a = renderHook(useBuildLibrary).result
  const b = renderHook(useBuildLibrary).result
  act(() => {
    a.current.save({ ...a.current.build, name: 'First name' })
  })
  act(() => {
    b.current.save({ ...b.current.build, name: 'Second name' })
  })
  expect(savedCharacters().map((c) => c.build.name)).toEqual(['First name', 'Second name (recovered copy)'])
  expect(b.current.build.name).toBe('Second name (recovered copy)')
  expect(b.current.notice).toMatch(/separate character/i)
})

it('keeps a failed duplicate editable through repeated failures and reloads the recovered build', () => {
  const tab = renderHook(useBuildLibrary).result
  act(() => {
    tab.current.save({ ...tab.current.build, name: 'Original' })
  })
  failNextWrite()
  act(() => {
    tab.current.create({ ...tab.current.build, name: 'Copy' })
  })
  expect(tab.current.notice).toMatch(/could not save/i)
  expect(savedCharacters()).toHaveLength(1)
  failNextWrite()
  act(() => {
    tab.current.save({ ...tab.current.build, racialAP: 2 })
  })
  expect(tab.current.build).toMatchObject({ name: 'Copy', racialAP: 2 })
  act(() => {
    tab.current.save({ ...tab.current.build, name: 'Recovered' })
  })
  expect(tab.current.notice).toBe('')
  expect(renderHook(useBuildLibrary).result.current.build).toMatchObject({ name: 'Recovered', racialAP: 2 })
  expect(savedCharacters().map((c) => c.build.name)).toEqual(['Original', 'Recovered'])
})

it('preserves a new character from each tab when a failed save collides with a new ID', () => {
  const a = renderHook(useBuildLibrary).result
  act(() => {
    a.current.save({ ...a.current.build, name: 'Original' })
  })
  const b = renderHook(useBuildLibrary).result
  failNextWrite()
  act(() => {
    a.current.create({ ...newBuild(), name: 'Local copy' })
  })
  act(() => {
    b.current.create({ ...newBuild(), name: 'Other tab' })
  })
  act(() => {
    a.current.save({ ...a.current.build, name: 'Recovered' })
  })
  expect(savedCharacters().map((c) => [c.id, c.build.name])).toEqual([
    [1, 'Original'],
    [2, 'Other tab'],
    [3, 'Recovered']
  ])
  expect(a.current.library.active).toBe(3)
})

it('can retry a failed write without editing the character again', () => {
  const tab = renderHook(useBuildLibrary).result
  failNextWrite()
  act(() => {
    tab.current.save({ ...tab.current.build, name: 'Unsaved' })
  })
  expect(tab.current.retrySave).toBeDefined()
  act(() => {
    tab.current.retrySave?.()
  })
  expect(savedCharacters()[0].build.name).toBe('Unsaved')
  expect(tab.current.retrySave).toBeUndefined()
})

it('creates a valid empty draft when separate tabs delete the last two characters', () => {
  const a = renderHook(useBuildLibrary).result
  act(() => {
    a.current.create({ ...newBuild(), name: 'Second' })
  })
  const b = renderHook(useBuildLibrary).result
  act(() => {
    a.current.removeCharacter(1)
  })
  act(() => {
    b.current.removeCharacter(2)
  })
  expect(savedCharacters()).toEqual([{ id: 3, build: newBuild() }])
  expect(b.current.library.active).toBe(3)
})

it('refreshes saved characters across tabs and rebases an edit from a previous render', () => {
  const a = renderHook(useBuildLibrary).result
  const b = renderHook(useBuildLibrary).result
  const previous = b.current
  act(() => {
    a.current.save({ ...a.current.build, racialAP: 2 })
  })
  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'yourddo:character-builder:v1', storageArea: localStorage })
    )
  })
  expect(b.current.build.racialAP).toBe(2)
  act(() => {
    previous.save({ ...previous.build, name: 'Renamed' })
  })
  expect(savedCharacters()[0].build).toMatchObject({ name: 'Renamed', racialAP: 2 })
})

it('opens healthy characters when the active record is malformed and preserves unreadable entries on save', () => {
  const key = 'yourddo:character-builder:v1'
  const healthy = { id: 2, build: { ...newBuild(), name: 'Keeper' } }
  const broken = { id: 9, build: { name: 'Damaged', levels: [] } }
  localStorage.setItem(key, JSON.stringify({ active: 9, characters: [null, broken, healthy] }))
  expect(savedCharacters()).toEqual([healthy])
  const tab = renderHook(useBuildLibrary).result
  expect(tab.current.build.name).toBe('Keeper')
  expect(tab.current.unreadableCount).toBe(2)
  act(() => {
    tab.current.save({ ...tab.current.build, name: 'Updated' })
  })
  act(() => {
    tab.current.create(newBuild())
  })
  expect(tab.current.library.active).toBe(10)
  const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as { unreadableCharacters: unknown[] }
  expect(stored.unreadableCharacters).toEqual([null, broken])
  expect(savedCharacters().map((c) => c.build.name)).toEqual(['Updated', 'My character'])
})

it('can start fresh when every saved entry is unreadable without overwriting those records', () => {
  const key = 'yourddo:character-builder:v1'
  const broken = { id: 4, build: { levels: [] } }
  localStorage.setItem(key, JSON.stringify({ active: 4, characters: [broken] }))
  expect(savedCharacters()).toEqual([])
  const tab = renderHook(useBuildLibrary).result
  expect(tab.current.library.active).toBe(5)
  act(() => {
    tab.current.save({ ...tab.current.build, name: 'New character' })
  })
  expect(savedCharacters().map((c) => c.id)).toEqual([5])
  const reloaded = renderHook(useBuildLibrary).result
  expect(reloaded.current.unreadableCount).toBe(1)
  expect(reloaded.current.build.name).toBe('New character')
  expect(JSON.parse(localStorage.getItem(key) ?? '{}')).toMatchObject({ unreadableCharacters: [broken] })
})

it('preserves damaged data on a failed recovery or when another tab changes it', async () => {
  const key = 'yourddo:character-builder:v1'
  localStorage.setItem(key, '{broken')
  const tab = renderHook(useBuildLibrary).result
  expect(tab.current.damagedRaw).toBe('{broken')
  const build = { ...newBuild(), name: 'Restored Fighter' }
  failNextWrite()
  await expect(tab.current.recover(build, '{broken')).rejects.toThrow()
  expect(localStorage.getItem(key)).toBe('{broken')
  localStorage.setItem(key, 'changed')
  await expect(tab.current.recover(build, '{broken')).rejects.toThrow(/changed after review/)
  expect(localStorage.getItem(key)).toBe('changed')
})

it('keeps a distinct recovery generation across saves, new characters and an emptied library', async () => {
  const key = 'yourddo:character-builder:v1'
  localStorage.setItem(key, '{broken')
  const tab = renderHook(useBuildLibrary).result
  await act(() => tab.current.recover(newBuild(), '{broken'))
  const recovered = savedCharacters()[0]
  expect(recovered.generation).toEqual(expect.any(String))
  act(() => {
    tab.current.removeCharacter(recovered.id)
  })
  act(() => {
    tab.current.create(newBuild())
  })
  expect(savedCharacters().map(c => c.generation)).toEqual([recovered.generation, recovered.generation])
})

it.each([false, true])('keeps the explicit resume character across a background edit (storage event: %s)', notified => {
  const older = renderHook(useBuildLibrary).result
  act(() => { older.current.save({ ...older.current.build, name: 'Bard' }) })
  const other = renderHook(useBuildLibrary).result
  act(() => { other.current.create({ ...newBuild(), name: 'Monk' }) })
  if (notified) act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'yourddo:character-builder:v1', storageArea: localStorage }))
  })
  act(() => { older.current.save({ ...older.current.build, name: 'Edited bard' }) })
  expect(older.current.build.name).toBe('Edited bard')
  expect(renderHook(useBuildLibrary).result.current.build.name).toBe('Monk')
  act(() => { older.current.open(older.current.library.active) })
  expect(renderHook(useBuildLibrary).result.current.build.name).toBe('Edited bard')
})
