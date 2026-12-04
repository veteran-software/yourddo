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
