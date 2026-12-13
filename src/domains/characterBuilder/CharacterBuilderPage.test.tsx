// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Picker } from './controls'
import CharacterBuilderPage from './CharacterBuilderPage'
import { savedCharacters } from './library'
import { newBuild } from './model'
import { FeaturePanels, ModifierPanel } from './SheetPanels'
import { Tomes } from './BuildSetupTools'

vi.mock(import('./catalog'), async (original) => ({
  ...(await original()),
  loadCharacterCatalog: vi.fn().mockRejectedValue(new Error('Catalog offline'))
}))

const key = 'yourddo:character-builder:v1'
afterEach(() => {
  cleanup()
  localStorage.removeItem(key)
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})

it('records named tomes in place of old totals and selects only one racial AP tome', async () => {
  const user = userEvent.setup()
  function TomePanel() {
    const [build, setBuild] = useState(() => ({ ...newBuild(), universalAP: 3, destinyTomes: 2 }))
    return (
      <Tomes build={build} data={{ skills: new Map() }} update={(patch) => {
        setBuild((current) => ({ ...current, ...patch }))
      }} />
    )
  }
  render(<MantineProvider env='test'><TomePanel /></MantineProvider>)
  expect(screen.getByText('Universal enhancement tomes · +3 AP')).toBeTruthy()
  expect(screen.getByText('Destiny tomes · +2 Destiny Points')).toBeTruthy()
  await user.click(screen.getByRole('radio', { name: 'Tome of Enhancement (Racial +1)' }))
  await user.click(screen.getByRole('radio', { name: 'Tome of Racial AP +3' }))
  expect(screen.getByRole('radio', { name: 'Tome of Enhancement (Racial +1)', checked: false })).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Tome of Racial AP +3', checked: true })).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Tome of Universal Enhancement +1 (Sharn)' }))
  expect(screen.getByText('Universal enhancement tomes · +1 AP')).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Tome of Universal Enhancement +1 (Demogorgon)' }))
  expect(screen.getByText('Universal enhancement tomes · +2 AP')).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Tome of Destiny +1 (Historic)' }))
  expect(screen.getByText('Destiny tomes · +1 Destiny Points')).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Tome of Destiny +1 (Historic)' }))
  expect(screen.getByText('Destiny tomes · +0 Destiny Points')).toBeTruthy()
})

it('distinguishes duplicate picker names by group while selecting their original records', async () => {
  const user = userEvent.setup()
  const pick = vi.fn()
  render(<MantineProvider env='test'><Picker label='Class' id={null} onPick={pick} items={[
    { group: 'Standard Classes', items: [{ id: 123456789, name: 'Twin' }] },
    { group: 'Archetypes', items: [{ id: 987654321, name: 'Twin' }] }
  ]} /></MantineProvider>)
  await user.click(screen.getByRole('combobox', { name: 'Class' }))
  expect(screen.getByRole('option', { name: 'Twin · Standard Classes' })).toBeTruthy()
  await user.click(screen.getByRole('option', { name: 'Twin · Archetypes' }))
  expect(pick).toHaveBeenCalledWith(987654321)
})

it('requires confirmation and resets only the active saved build in place', async () => {
  const user = userEvent.setup()
  const other = { id: 1, build: { ...newBuild(), name: 'Bard', racialAP: 4 } }
  const build = { ...newBuild(), name: 'Warlock', supremeTome: 8, unlocks: [24] }
  build.levels[0].classId = 1879098842
  build.levels[35].decisions.push({ kind: 'ability', ability: 'Charisma' })
  const raw = JSON.stringify({ active: 2, characters: [other, { id: 2, build }] })
  localStorage.setItem(key, raw)
  render(
    <MantineProvider env='test'>
      <CharacterBuilderPage />
    </MantineProvider>
  )

  const trigger = screen.getByRole('button', { name: 'Reset build' })
  await user.click(trigger)
  const dialog = () => within(screen.getByRole('dialog', { name: 'Reset this build?' }))
  expect(dialog().getByText('Warlock')).toBeDefined()
  await user.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(localStorage.getItem(key)).toBe(raw)
  await user.click(trigger)
  await user.click(dialog().getByRole('button', { name: 'Reset build' }))
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({
    active: 2,
    nextId: 3,
    characters: [other, { id: 2, build: { ...newBuild(), name: 'Warlock' } }]
  })
})

it('confirms deletion, preserves the active character, and opens a fresh draft after the last deletion', async () => {
  const user = userEvent.setup()
  const characters = ['Bard', 'Rogue', 'Wizard'].map((name, i) => ({ id: i + 1, build: { ...newBuild(), name } }))
  const raw = JSON.stringify({ active: 2, characters })
  localStorage.setItem(key, raw)
  render(
    <MantineProvider env='test'>
      <CharacterBuilderPage />
    </MantineProvider>
  )
  await user.click(screen.getByRole('button', { name: /Saved characters/ }))
  const list = () => within(screen.getByRole('dialog', { name: 'Saved characters' }))
  const confirm = () => within(screen.getByRole('dialog', { name: 'Delete saved character?' }))
  await user.click(list().getByRole('button', { name: 'Delete Wizard' }))
  expect(confirm().getByText('Wizard')).toBeDefined()
  await user.click(confirm().getByRole('button', { name: 'Cancel' }))
  expect(localStorage.getItem(key)).toBe(raw)
  for (const [name, active, remaining] of [
    ['Wizard', 2, characters.slice(0, 2)],
    ['Rogue', 1, characters.slice(0, 1)],
    ['Bard', 4, [{ id: 4, build: newBuild() }]]
  ] as const) {
    await user.click(list().getByRole('button', { name: 'Delete ' + name }))
    await user.click(confirm().getByRole('button', { name: 'Delete character' }))
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toMatchObject({ active, characters: remaining })
    expect(list().queryByRole('button', { name: 'Delete ' + name })).toBeNull()
  }
})

it('reveals matching modifiers across groups and restores the open groups when the filter clears', async () => {
  const user = userEvent.setup()
  const sheet = {
    skills: new Map<number, number>(),
    stats: {},
    totals: new Map([
      ['Will Save vs. Spells', 3],
      ['Spell Critical Chance (%)', 5]
    ]),
    activeChanges: new Map([['Spell Critical Chance (%)', 2]]),
    modifierSources: new Map([
      [
        'Spell Critical Chance (%)',
        [
          { name: 'Spell Critical', detail: 'Archmage (Wiz)', value: 3 },
          { name: 'Critical stance', detail: 'Active', value: 2 }
        ]
      ]
    ])
  }
  render(
    <MantineProvider env='test'>
      <ModifierPanel sheet={sheet} skills={new Map()} />
    </MantineProvider>
  )
  const group = (name: RegExp) => screen.getByRole('button', { name })
  await user.click(group(/Defense & saves/))
  const search = screen.getByRole('searchbox')
  await user.type(search, 'spell')
  expect(group(/Spellcasting/).getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByText('5%')).toBeDefined()
  expect(screen.getByText('Active adjustment 2%')).toBeDefined()
  await user.click(group(/^Show sources for Spell Critical Chance$/))
  const dialog = within(screen.getByRole('dialog', { name: 'Spell Critical Chance' }))
  for (const text of ['5%', 'Spell Critical', 'Archmage (Wiz)', '+3%', 'Critical stance', 'Active', '+2%'])
    expect(dialog.getByText(text)).toBeDefined()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.type(search, 'xyz')
  expect(screen.getByRole('status').textContent).toBe('No matching modifiers.')
  await user.click(group(/^Clear filter$/))
  expect(document.activeElement).toBe(search)
  expect(group(/Defense & saves/).getAttribute('aria-expanded')).toBe('true')
  expect(group(/Spellcasting/).getAttribute('aria-expanded')).toBe('false')
})

it('shows a skill trained across levels even when no bonus grants a modifier for it', async () => {
  const user = userEvent.setup()
  const jump = {
    id: 1,
    name: 'Jump',
    keyAbility: 'Strength',
    canUseUntrained: true,
    classSkillFor: [],
    armorCheckPenaltyMultiplier: 1,
    description: ''
  }
  const sheet = {
    skills: new Map([[jump.id, 3.5]]),
    stats: { Strength: 14 },
    totals: new Map(),
    modifierSources: new Map(),
    activeChanges: new Map()
  }
  const perform = { ...jump, id: 2, name: 'Perform', keyAbility: 'Charisma', canUseUntrained: false }
  sheet.totals.set('Perform', 1)
  sheet.modifierSources.set('Perform', [{ name: 'Skill tome', value: 1 }])
  render(
    <MantineProvider env='test'>
      <ModifierPanel sheet={sheet} skills={new Map([[jump.id, jump], [perform.id, perform]])} />
    </MantineProvider>
  )
  await user.type(screen.getByRole('searchbox'), 'jump')
  expect(screen.getByText('5.5')).toBeDefined()
  await user.click(screen.getByRole('button', { name: 'Show sources for Jump' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Jump' }))
  for (const text of ['Total skill score', '5.5', 'Trained ranks', '+3.5', 'Strength modifier', '+2'])
    expect(dialog.getByText(text)).toBeDefined()
  await user.keyboard('{Escape}')
  await user.clear(screen.getByRole('searchbox'))
  await user.type(screen.getByRole('searchbox'), 'perform')
  expect(screen.getByText('Requires training')).toBeDefined()
  await user.click(screen.getByRole('button', { name: 'Show sources for Perform' }))
  const locked = within(screen.getByRole('dialog', { name: 'Perform' }))
  for (const text of ['Bonuses awaiting training', 'Skill tome', '+1']) expect(locked.getByText(text)).toBeDefined()
})

it('shows each owned feature in one panel and exposes the stance switch without opening details', async () => {
  const user = userEvent.setup()
  const sources = new Map([
    [1, { feature: { id: 1, name: 'Toughness', description: 'Gain hit points.' }, count: 2 }],
    [2, { feature: { id: 2, name: 'Tainted Spellcasting' }, count: 1 }],
    [
      6,
      {
        feature: { id: 6, name: 'Planar Power', description: '+60 Spell Points' },
        count: 1,
        treeName: 'Tainted Scholar (Wlk)',
        treeRank: 2
      }
    ],
    [
      7,
      {
        feature: { id: 7, name: 'Planar Power', description: '+30 Spell Points' },
        count: 1,
        treeName: 'Tainted Scholar (Wlk)',
        treeRank: 1
      }
    ],
    [
      3,
      {
        feature: {
          id: 3,
          name: 'Power Attack',
          toggleStatId: 4,
          description: 'Offensive Combat Stance: Trade accuracy for damage.'
        },
        count: 1
      }
    ],
    [4, { feature: { id: 4, name: 'Destiny mantle', abilityType: 'destinyMantle' }, count: 1 }],
    [
      5,
      {
        feature: {
          id: 5,
          name: 'Precision',
          toggleStatId: 6,
          description: 'Offensive Combat Stance: Increase accuracy.'
        },
        count: 1
      }
    ]
  ])
  const add = vi.fn()
  render(
    <MantineProvider env='test'>
      <FeaturePanels
        sheet={{
          sources,
          automatic: new Map([[1, [1, 3]]]),
          feats: new Map([
            [1, 2],
            [3, 1]
          ]),
          active: new Set([3])
        }}
        add={add}
      />
    </MantineProvider>
  )
  const panel = (name: string) => within(screen.getByRole('region', { name }))
  expect(panel('Feats').getByText('Toughness ×2')).toBeDefined()
  expect(panel('Feats').getByText('Granted at level 1, 3')).toBeDefined()
  expect(panel('Feats').queryByText('Power Attack')).toBeNull()
  expect(panel('Abilities').getByText('Tainted Spellcasting')).toBeDefined()
  const powers = panel('Abilities').getAllByRole('button', { name: /Details for Planar Power/ })
  expect(powers.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Details for Planar Power · Rank I from Tainted Scholar (Wlk)',
    'Details for Planar Power · Rank II from Tainted Scholar (Wlk)'
  ])
  expect(panel('Abilities').getAllByText('Tainted Scholar (Wlk)')).toHaveLength(2)
  await user.click(powers[1])
  const ability = within(screen.getByRole('dialog', { name: 'Planar Power · Rank II' }))
  expect(ability.getByText('Ability · Tainted Scholar (Wlk)')).toBeDefined()
  expect(ability.getByText('+60 Spell Points')).toBeDefined()
  await user.click(screen.getByRole('button', { name: 'Close feature details' }))
  expect(panel('Stances').getAllByRole('switch')).toHaveLength(3)
  expect(
    panel('Stances').getByRole('switch', { name: 'Precision', description: 'Replaces Power Attack' })
  ).toBeDefined()
  await user.click(panel('Stances').getByRole('switch', { name: 'Power Attack' }))
  expect(add).toHaveBeenCalledWith({ kind: 'toggle', id: 3, active: false })
  await user.click(panel('Feats').getByRole('button', { name: 'Details for Toughness' }))
  const feat = within(screen.getByRole('dialog', { name: 'Toughness' }))
  expect(feat.getByText('Gain hit points.')).toBeDefined()
  expect(feat.getByText('Granted at level')).toBeDefined()
  expect(feat.getByText('1, 3')).toBeDefined()
})

it('recovers a damaged library only after confirming a valid imported character', async () => {
  const user = userEvent.setup()
  localStorage.setItem(key, '{broken')
  render(
    <MantineProvider env='test'>
      <CharacterBuilderPage />
    </MantineProvider>
  )
  const input = document.querySelector('input[type=file]')
  if (!input) throw Error('Missing character import input')
  const file = { text: () => Promise.resolve(JSON.stringify({ ...newBuild(), name: 'Restored Fighter' })) }
  const upload = () => fireEvent.change(input, { target: { files: [file] } })
  upload()
  const dialog = () => within(screen.getByRole('dialog', { name: 'Recover character library?' }))
  await screen.findByRole('dialog', { name: 'Recover character library?' })
  expect(dialog().getByRole('button', { name: 'Download damaged library' })).toBeTruthy()
  await user.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(localStorage.getItem(key)).toBe('{broken')
  upload()
  await screen.findByRole('dialog', { name: 'Recover character library?' })
  await user.click(dialog().getByRole('button', { name: 'Replace library' }))
  await waitFor(() => {
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toMatchObject({
      characters: [{ build: { name: 'Restored Fighter' } }]
    })
  })
})

it('preserves a character after canceled navigation and releases the guard after retry', async () => {
  const user = userEvent.setup()
  localStorage.setItem(key, JSON.stringify({ ...newBuild(), name: 'Fighter', supremeTome: 8 }))
  const router = createMemoryRouter([
    { path: '/builder', element: <CharacterBuilderPage /> },
    { path: '/', element: <p>Home</p> }
  ], { initialEntries: ['/', '/builder'] })
  render(<MantineProvider env='test'><RouterProvider router={router} /></MantineProvider>)
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    await user.click(screen.getByRole('button', { name: 'Reset build' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset build' }))
    const retry = await screen.findByRole('button', { name: 'Retry save' })
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
    await act(() => router.navigate(-1))
    expect(confirm).toHaveBeenCalledOnce()
    expect(router.state.location.pathname).toBe('/builder')
    await user.click(retry)
    expect(savedCharacters()[0].build.supremeTome).toBe(newBuild().supremeTome)
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/')
  } finally {
    write.mockRestore()
    confirm.mockRestore()
  }
})
