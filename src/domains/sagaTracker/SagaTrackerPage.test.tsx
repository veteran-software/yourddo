// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSagaTrackerData } from './data.ts'
import SagaTrackerPage from './SagaTrackerPage.tsx'
import { loadProgress, saveProgress } from './storage.ts'

vi.mock('./data.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data.ts')>()
  return { ...actual, loadSagaTrackerData: vi.fn() }
})

vi.mock('./storage.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./storage.ts')>()
  return {
    ...actual,
    loadProgress: vi.fn(),
    saveProgress: vi.fn(),
    readActiveTab: vi.fn(() => 'heroic'),
    writeActiveTab: vi.fn()
  }
})

const data = {
  sagas: [
    { id: 'heroic', name: 'Heroic Adventure', levelRange: '3-5', npcs: ['Hero NPC', 'Second NPC'] },
    { id: 'epic', name: 'Epic Adventure', levelRange: '20-22', npcs: ['Epic NPC'] },
    { id: 'legendary', name: 'Legendary Adventure', levelRange: '31', npcs: ['Legend NPC'] }
  ],
  quests: [
    { id: 'alpha', name: 'Alpha [Quest]', level: 3, sagas: ['heroic', 'epic'] },
    { id: 'beta', name: 'Beta Quest', level: 3, sagas: ['heroic'] }
  ]
}

const emptyProgress = {
  sagaStatus: Object.fromEntries(data.sagas.map(({ id }) => [id, { completed: false, turnedIn: false }])),
  questDoneAt: {},
  turnedInAt: {}
}

const renderPage = () =>
  render(
    <MantineProvider env='test'>
      <SagaTrackerPage />
    </MantineProvider>
  )

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn()
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.mocked(loadSagaTrackerData).mockReset()
  vi.mocked(loadProgress).mockReset()
  vi.mocked(saveProgress).mockReset()
  vi.mocked(loadSagaTrackerData).mockResolvedValue(data)
  vi.mocked(loadProgress).mockResolvedValue({ progress: emptyProgress, storageAvailable: true })
  vi.mocked(saveProgress).mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.removeItem('yourddo:saga-tracker:session:v1')
})

describe('SagaTrackerPage', () => {
  it('uses TrackerLayout for title, description, initialization, summary, and category tabs', async () => {
    let resolveData!: (value: typeof data) => void
    vi.mocked(loadSagaTrackerData).mockReturnValueOnce(new Promise((resolve) => (resolveData = resolve)))
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Saga Tracker' })).toBeTruthy()
    expect(screen.getByText('Track your DDO saga completion.')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Loading Saga Tracker')
    resolveData(data)
    expect(await screen.findByText('0 / 3 completed')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Heroic' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Epic' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Legendary' })).toBeTruthy()
    expect(screen.getByText('Heroic Adventure')).toBeTruthy()
  })

  it('runs one checklist for multiple sagas and prioritizes shared unfinished quests', async () => {
    vi.mocked(loadSagaTrackerData).mockResolvedValue({
      ...data,
      quests: data.quests.map((quest) => (quest.id === 'beta' ? { ...quest, level: 2 } : quest))
    })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('tab', { name: 'Session planner' }))
    const picker = screen.getByRole('combobox', { name: 'Add a saga to this session' })
    expect(screen.getByText('Choose your sagas to begin')).toBeTruthy()
    for (const name of ['Heroic Adventure', 'Epic Adventure']) {
      await user.type(picker, name)
      await user.click(screen.getByRole('option', { name }))
    }
    const checklist = within(screen.getByRole('region', { name: 'Quest checklist' }))
    expect(checklist.getByText('2 quests left')).toBeTruthy()
    expect(checklist.getByText('1 shared')).toBeTruthy()
    const [first, second] = checklist.getAllByRole<HTMLInputElement>('checkbox')
    expect(first.getAttribute('aria-label')).toBe('Complete Alpha [Quest]')
    first.focus()
    await user.keyboard('[Space]')
    expect(checklist.getByText('1 quest left')).toBeTruthy()
    expect(document.activeElement).toBe(second)
    expect(screen.getByText('Ready to turn in')).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Saga progress' }))
    await user.click(screen.getByRole('tab', { name: 'Epic' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Epic Adventure as completed' }).checked).toBe(
      true
    )
    await user.click(screen.getByRole('tab', { name: 'Session planner' }))
    expect(within(screen.getByRole('list', { name: 'Selected sagas' })).getAllByRole('listitem')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Remove Heroic Adventure from session' }))
    expect(screen.getByText('Your session checklist is complete')).toBeTruthy()
  })

  it('counts credit per current run and restores earlier credit when undoing a repeat', async () => {
    vi.mocked(loadProgress).mockResolvedValue({
      progress: { ...emptyProgress, questDoneAt: { alpha: 10 }, turnedInAt: { epic: 20 } },
      storageAvailable: true
    })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('tab', { name: 'Session planner' }))
    const picker = screen.getByRole('combobox', { name: 'Add a saga to this session' })
    for (const name of ['Heroic Adventure', 'Epic Adventure']) {
      await user.type(picker, name)
      await user.click(screen.getByRole('option', { name }))
    }
    const checklist = within(screen.getByRole('region', { name: 'Quest checklist' }))
    const shared = checklist.getByRole('checkbox', { name: 'Complete Alpha [Quest]' })
    const row = shared.closest('li')
    expect(row?.textContent).toContain('Epic Adventure')
    expect(row?.textContent).not.toContain('Heroic Adventure')
    expect(checklist.queryByText('1 shared')).toBeNull()

    await user.click(shared)
    await user.click(checklist.getByRole('button', { name: 'Undo' }))
    expect(checklist.getByRole('checkbox', { name: 'Complete Alpha [Quest]' })).toBeTruthy()
    await waitFor(() => {
      expect(vi.mocked(saveProgress).mock.lastCall?.[1].questDoneAt).toEqual({ alpha: 10 })
    })
  })

  it('shows the newer stored completion after undo conflicts with another tab', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('tab', { name: 'Session planner' }))
    await user.click(screen.getByRole('combobox', { name: 'Add a saga to this session' }))
    await user.click(screen.getByRole('option', { name: 'Heroic Adventure' }))
    await user.click(screen.getByRole('checkbox', { name: 'Complete Alpha [Quest]' }))
    vi.mocked(saveProgress).mockImplementationOnce((_sagas, _progress, _driver, edit) => {
      edit?.onQuestConflict?.('alpha', Date.now() + 1)
      return Promise.resolve(true)
    })
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText(/newer edit was kept/)).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'Complete Alpha [Quest]' })).toBeNull()
  })
  it('shows a friendly CDN error and retries without reloading the page', async () => {
    vi.mocked(loadSagaTrackerData).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(data)
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText('Saga Tracker is unavailable')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Heroic Adventure')).toBeTruthy()
    expect(loadSagaTrackerData).toHaveBeenCalledTimes(2)
  })

  it('expands quests and derives incomplete, indeterminate, and complete checkbox states', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    expect(screen.getByText('Contacts: Hero NPC, Second NPC')).toBeTruthy()
    const sagaCheckbox = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Mark Heroic Adventure as completed'
    })
    const completionColor = () =>
      sagaCheckbox.closest<HTMLElement>('.mantine-Checkbox-root')?.style.getPropertyValue('--checkbox-color')
    expect(completionColor()).toBe('var(--mantine-color-red-6)')
    await user.click(screen.getByRole('button', { name: 'Show Quests' }))
    expect(screen.getByRole('button', { name: 'Hide Quests' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByText('Lv 3')).toHaveLength(2)
    await user.click(screen.getByRole('checkbox', { name: 'Mark quest Alpha [Quest] as completed' }))
    expect(sagaCheckbox.indeterminate).toBe(true)
    expect(completionColor()).toBe('var(--mantine-color-yellow-6)')
    await user.click(screen.getByRole('checkbox', { name: 'Mark quest Beta Quest as completed' }))
    expect(sagaCheckbox.checked).toBe(true)
    expect(completionColor()).toBe('var(--mantine-color-green-8)')
    await user.click(sagaCheckbox)
    expect(sagaCheckbox.checked).toBe(false)
  })

  it('counts individual and bulk checks after imported future cutoffs and clears them on a new run', async () => {
    const future = Date.now() + 60000
    vi.mocked(loadProgress).mockResolvedValue({ storageAvailable: true, progress: {
      ...emptyProgress, turnedInAt: { heroic: future, epic: future + 1000 }
    } })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Show Quests' }))
    const quest = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark quest Alpha [Quest] as completed' })
    const saga = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' })
    await user.click(quest)
    expect(quest.checked).toBe(true)
    expect(saga.indeterminate).toBe(true)
    await user.click(saga)
    expect(saga.checked).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: 'Mark Heroic Adventure as turned in' }))
    await user.click(screen.getByRole('button', { name: 'New Run' }))
    expect(saga.checked).toBe(false)
    expect(quest.checked).toBe(false)
    await user.click(saga)
    expect(quest.checked).toBe(true)
    expect(saga.checked).toBe(true)
  })

  it('handles turn-in, new run, reset confirmation, and preserves a usable page', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const turnedIn = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as turned in' })
    await user.click(turnedIn)
    expect(turnedIn.checked).toBe(true)
    await user.click(screen.getByRole('button', { name: 'New Run' }))
    expect(turnedIn.checked).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Reset Progress' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Reset Progress' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset Progress' }))
    expect(await screen.findByText('Saga Tracker progress was reset.')).toBeTruthy()
  })

  it('keeps focus while using Space, Tab, and Shift+Tab through an expanded quest list', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const expand = screen.getByRole('button', { name: 'Show Quests' })
    const newRun = screen.getByRole('button', { name: 'New Run' })
    expand.focus()
    await user.keyboard('{Enter}')
    await user.tab()
    expect(document.activeElement).toBe(newRun)
    const quests = screen.getAllByRole<HTMLInputElement>('checkbox', { name: /^Mark quest / })
    for (const quest of quests) {
      await user.tab()
      expect(document.activeElement).toBe(quest)
      await user.keyboard('[Space]')
      expect(quest.checked).toBe(true)
      expect(document.activeElement).toBe(quest)
    }
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(
      true
    )
    await user.tab()
    expect(document.activeElement).not.toBe(quests.at(-1))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(quests.at(-1))
    await user.keyboard('[Space]')
    expect(quests.at(-1)?.checked).toBe(false)
    expect(document.activeElement).toBe(quests.at(-1))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(quests[0])
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(newRun)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(expand)
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('checkbox', { name: /^Mark quest / })).toBeNull()
    expect(document.activeElement).toBe(expand)
    await user.tab()
    expect(document.activeElement).toBe(newRun)
  })

  it('preserves keyboard focus and shared completion across filtered saga lists', async () => {
    vi.mocked(loadSagaTrackerData).mockResolvedValue({
      sagas: [...data.sagas, { id: 'other', name: 'Other Adventure', levelRange: '3', npcs: ['Other NPC'] }],
      quests: data.quests.map((quest) =>
        quest.id === 'alpha' ? { ...quest, sagas: [...quest.sagas, 'other'] } : quest
      )
    })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const search = screen.getByRole('textbox', { name: 'Search sagas and quests' })
    await user.type(search, 'Alpha')
    expect(document.activeElement).toBe(search)
    const [first, shared] = screen.getAllByRole<HTMLInputElement>('checkbox', {
      name: 'Mark quest Alpha [Quest] as completed'
    })
    first.focus()
    await user.keyboard('[Space]')
    expect(first.checked).toBe(true)
    expect(shared.checked).toBe(true)
    expect(document.activeElement).toBe(first)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Mark Other Adventure as completed' }))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(first)
    await user.keyboard('[Space]')
    expect(first.checked).toBe(false)
    expect(shared.checked).toBe(false)
    expect(document.activeElement).toBe(first)
    await user.clear(search)
    await user.type(search, 'no such quest')
    expect(screen.queryByRole('checkbox', { name: /^Mark quest / })).toBeNull()
    expect(document.activeElement).toBe(search)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Clear search' }))
  })

  it('searches after three characters, expands matching quests, highlights safely, and clears', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const search = screen.getByRole('textbox', { name: 'Search sagas and quests' })
    fireEvent.change(search, { target: { value: '[qu' } })
    expect(screen.getByText('Heroic Adventure')).toBeTruthy()
    expect(screen.getByText('[Qu', { selector: 'mark' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hide Quests' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.queryByText('[Qu', { selector: 'mark' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show Quests' })).toBeTruthy()
  })

  it('honors manual expansion for saga and quest searches and restores the unfiltered list', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const search = screen.getByRole('textbox', { name: 'Search sagas and quests' })
    const toggle = (name: string) => user.click(screen.getByRole('button', { name }))
    const quest = () => screen.queryByRole('checkbox', { name: 'Mark quest Alpha [Quest] as completed' })
    await toggle('Show Quests')
    fireEvent.change(search, { target: { value: 'Adventure' } })
    await toggle('Show Quests')
    expect(quest()).toBeTruthy()
    await toggle('Hide Quests')
    expect(quest()).toBeNull()
    fireEvent.change(search, { target: { value: 'Alpha' } })
    expect(quest()).toBeTruthy()
    await toggle('Hide Quests')
    expect(quest()).toBeNull()
    await toggle('Show Quests')
    expect(screen.getAllByRole('checkbox', { name: /^Mark quest / })).toHaveLength(1)
    await toggle('Clear search')
    expect(screen.getAllByRole('checkbox', { name: /^Mark quest / })).toHaveLength(2)
  })

  it.each([true, false])('respects a reset decision during import (confirmed %s)', async (confirmed) => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Heroic Adventure')
    const pending = Promise.withResolvers<string>()
    fireEvent.change(screen.getByLabelText('Import Saga Tracker backup'), {
      target: { files: [{ text: () => pending.promise }] }
    })
    await user.click(screen.getByRole('button', { name: 'Reset Progress' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmed ? 'Reset Progress' : 'Cancel' }))
    await act(async () => {
      pending.resolve(JSON.stringify({ version: 2, items: [], questDoneAt: { alpha: 20, beta: 20 }, turnedInAt: {} }))
      await pending.promise
    })
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(!confirmed)
    expect(screen.getByText(confirmed ? /progress was reset/ : /backup imported/)).toBeTruthy()
  })

  it('imports a valid backup and rejects malformed data without applying it', async () => {
    renderPage()
    await screen.findByText('Heroic Adventure')
    const input = screen.getByLabelText('Import Saga Tracker backup')
    const older = Promise.withResolvers<string>()
    fireEvent.change(input, { target: { files: [{ text: () => older.promise }] } })
    const validFile = {
      text: () =>
        Promise.resolve(
          JSON.stringify({
            version: 2,
            items: [{ id: 'heroic', completed: false, turnedIn: true }],
            questDoneAt: { alpha: 20, beta: 20 },
            turnedInAt: { heroic: 10 }
          })
        )
    }
    fireEvent.change(input, { target: { files: [validFile] } })
    expect(await screen.findByText('Saga Tracker backup imported. 4 of 4 records matched.')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(
      true
    )
    await act(async () => {
      older.resolve(JSON.stringify({ version: 2, items: [], questDoneAt: {}, turnedInAt: {} }))
      await older.promise
    })
    expect(screen.getByText('Saga Tracker backup imported. 4 of 4 records matched.')).toBeTruthy()
    const obsolete = { version: 2, items: [], questDoneAt: { retired: 20 }, turnedInAt: {} }
    fireEvent.change(input, { target: { files: [{ text: () => Promise.resolve(JSON.stringify(obsolete)) }] } })
    expect(await screen.findByText(/0 of 1 records match/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(
      true
    )
    const empty = { version: 2, items: [], questDoneAt: {}, turnedInAt: {} }
    fireEvent.change(input, { target: { files: [{ text: () => Promise.resolve(JSON.stringify(empty)) }] } })
    expect(await screen.findByText(/file contains no progress records/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(true)
    const malformedFile = { text: () => Promise.resolve('{broken') }
    fireEvent.change(input, { target: { files: [malformedFile] } })
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('JSON')
    })
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Heroic Adventure as completed' }).checked).toBe(
      true
    )
  })

  it('exports reconciled progress including quests saved in another tab', async () => {
    const user = userEvent.setup()
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:backup')
    const revokeObjectURL = vi.fn()
    Object.defineProperties(URL, {
      createObjectURL: { configurable: true, value: createObjectURL },
      revokeObjectURL: { configurable: true, value: revokeObjectURL }
    })
    renderPage()
    await screen.findByText('Heroic Adventure')
    vi.mocked(loadProgress).mockResolvedValue({
      progress: { ...emptyProgress, questDoneAt: { alpha: 10, beta: 20 } },
      storageAvailable: true
    })
    await user.click(screen.getByRole('button', { name: 'Export' }))
    const reader = new FileReader()
    const text = new Promise<string>((resolve) => {
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : '')
      }
    })
    reader.readAsText(createObjectURL.mock.calls[0][0])
    expect(JSON.parse(await text)).toMatchObject({ version: 2, questDoneAt: { alpha: 10, beta: 20 } })
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Saga Tracker backup exported successfully.')).toBeTruthy()
    await waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:backup')
    })
  })
})
