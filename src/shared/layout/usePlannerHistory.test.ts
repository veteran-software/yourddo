// @vitest-environment jsdom
import { act, renderHook, cleanup } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { usePlannerHistory } from './usePlannerHistory'

afterEach(() => {
  cleanup()
  localStorage.clear()
})
it('merges edits from two tabs, deduplicates retries and respects explicit clears', async () => {
  const open = () => renderHook(() => usePlannerHistory(() => 0, 'gear-planner')).result
  const a = open(),
    b = open()
  async function edit(tab: typeof a, label: string) {
    act(() => {
      tab.current.edit((n) => n + 1, label)
    })
    await act(async () => {
      expect(await tab.current.saveEntries()).toBe(true)
    })
  }
  await edit(a, 'Added a setup')
  await edit(b, 'Renamed setup')
  await act(async () => {
    await b.current.saveEntries()
  })
  expect(b.current.entries.map((e) => e.description)).toEqual(['Renamed setup', 'Added a setup'])
  expect(open().current.entries).toEqual(b.current.entries)
  act(() => {
    a.current.clear(() => 0)
  })
  await act(async () => {
    await a.current.saveEntries()
  })
  await edit(b, 'After clear')
  expect(open().current.entries.map((e) => e.description)).toEqual(['After clear'])
})
