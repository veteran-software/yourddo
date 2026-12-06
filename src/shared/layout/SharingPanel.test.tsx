// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SharingPanel from './SharingPanel'

beforeEach(() => vi.stubGlobal('matchMedia', () => ({
  matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()
})))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function startImport() {
  const load = vi.fn((text: string) => text)
  const view = render(<MantineProvider env='test'><SharingPanel discord='' forum=''
    jsonImport={{ label: 'Backup', load }} /></MantineProvider>)
  const select = (name: string) => {
    const pending = Promise.withResolvers<string>()
    const file = new File([], name + '.json')
    Object.defineProperty(file, 'text', { value: () => pending.promise })
    const input = view.container.querySelector('input[type=file]')
    if (!input) throw new Error('Missing backup file input')
    fireEvent.change(input, { target: { files: [file] } })
    return {
      finish: (text: string) => act(async () => {
        pending.resolve(text)
        await pending.promise
      }),
      fail: () => act(async () => {
        pending.reject(new Error('Read failed'))
        await pending.promise.catch(() => undefined)
      })
    }
  }
  return { view, select, load }
}

it.each(['success', 'failure'])('ignores a stale file %s after the newer backup loads', async result => {
  const { select, load } = startImport()
  const old = select('old')
  const latest = select('new')
  await latest.finish('new backup')
  if (result === 'success') await old.finish('old backup')
  else await old.fail()
  expect(load.mock.calls).toEqual([['new backup']])
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Backup' }).value).toBe('new backup')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('invalidates pending file reads when editing the pasted backup or closing the panel', async () => {
  const { view, select, load } = startImport()
  const old = select('old')
  fireEvent.change(screen.getByRole('textbox', { name: 'Backup' }), { target: { value: 'pasted' } })
  await old.finish('superseded')
  fireEvent.click(screen.getByRole('button', { name: 'Load Build' }))
  const pending = select('last')
  view.unmount()
  await pending.finish('closed')
  expect(load.mock.calls).toEqual([['pasted']])
})
