// @vitest-environment jsdom

import { newBuild } from '../characterBuilder/model'
import { TroveProvider } from './components/TroveInventory'
import userEvent from '@testing-library/user-event'
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { validateEssenceCraftingDataset } from '../essenceCrafting/data.ts'
import { createEssenceCraftingTestPayload } from '../essenceCrafting/test-fixture.ts'
import { gearPlannerAugmentIdentity } from './augments'
import { collectRecommendationEffects, createAugmentRecommender } from './augmentRecommendations'
import { emptyGearCraftingData } from './crafting.ts'
import { loadGearPlannerData } from './data.ts'
import {
  allGearPlannerSlots,
  gearPlannerCharacterSlots,
  type GearPlannerCurse,
  type GearPlannerAugment,
  type GearPlannerData,
  type GearPlannerFiligree,
  type GearPlannerFiligreeSetDefinition,
  type GearPlannerItem,
  gearPlannerSlots
} from './gearPlanner.types.ts'
import { findSlotReplacements, shortlistReplacements } from './slotUpgrades'
import { createBrowserFocusRanker } from './focusStats'
import { prepareGearPlannerCandidates } from './planner'
import { searchRegear, type RegearRequest } from './regear'
import { searchUpgradePaths, type PathRequest } from './upgradePaths'
import { comparisonRows, loadoutSnapshot } from './loadoutComparison'
import { milestoneStorageKey } from './levelMilestones'
import { gearPlannerPermalink } from './sharing'
import { createDefaultGearPlannerState, createGearPlannerSetup } from './setups'
import BuildDataChangesTool from './tools/BuildDataChangesTool'
import GearPlannerPage from './GearPlannerPage.tsx'
import { readTroveInventory, serializeTroveInventory, troveStorageKey, TroveSnapshot } from './trove'
import { pendingTroveEquippedKey } from './troveV5'
import { createGearPlannerExport, GEAR_PLANNER_STORAGE_KEY, parsePersistedGearPlannerState } from './plannerStorage.ts'
import { createGearPlannerReforgingData, emptyGearPlannerReforgingData } from './reforging.ts'
import type { ReforgingEntry } from '../nearlyFinished/nearlyFinished.types.ts'

it('distinguishes catalog refreshes within one game release without exposing revision IDs', () => {
  const revision = { gameVersion: '82.1.0', dataVersion: 1796264686 }
  const sections = { Stats: [], Equipment: [], Augments: [], 'Set tiers': [] }
  render(<MantineProvider env='test'><BuildDataChangesTool hasGear revision={revision} report={{ key: 'test',
    comparison: { before: { revision: { ...revision, dataVersion: 1796264000 }, sections }, after: { revision, sections } }
  }} /></MantineProvider>)
  expect(screen.getByText('Previous catalog · U82.1.0')).toBeTruthy()
  expect(screen.getByText('Current catalog · U82.1.0')).toBeTruthy()
  expect(document.body.textContent).not.toContain('1796264')
})

const essenceData = validateEssenceCraftingDataset(createEssenceCraftingTestPayload())

vi.mock(import('./data.ts'), async (original) => ({
  ...(await original()),
  loadGearPlannerData: vi.fn()
}))

vi.mock(import('../essenceCrafting/data.ts'), async (original) => ({
  ...(await original()),
  loadEssenceCraftingData: vi.fn()
}))

const data: GearPlannerData = {
  standardSets: new Map([
    [
      'Arcane Barrier',
      {
        name: 'Arcane Barrier',
        thresholds: [
          { threshold: 3, effects: [{ name: 'Magical Resistance Rating Cap', bonus: 'Artifact', modifier: 30 }] }
        ]
      }
    ]
  ]),
  sourceDatasets: [],
  items: [],
  itemsBySlot: Object.fromEntries(
    allGearPlannerSlots.map((slot) => [slot, []])
  ) as unknown as GearPlannerData['itemsBySlot'],
  augments: [],
  curses: [],
  filigrees: [],
  filigreeSetDefinitions: [],
  filigreeSetDefinitionByName: new Map(),
  crafting: emptyGearCraftingData,
  reforging: emptyGearPlannerReforgingData,
  rawItemCount: 0,
  normalizedItemCount: 0,
  rejectedItemCount: 0
}

const item = (
  id: string,
  slot: GearPlannerItem['slot'],
  name: string,
  minimumLevel = 10,
  enchantments?: GearPlannerItem['source']['enchantments'],
  setNames: readonly string[] = [],
  augments?: GearPlannerItem['source']['augments']
): GearPlannerItem => ({
  id,
  slot,
  sourceFile: 'test.json',
  minimumLevel,
  source: {
    name,
    minLevel: minimumLevel,
    type: slot === gearPlannerSlots.armor ? 'Heavy Armor' : 'Test Item',
    enchantments,
    ...(setNames.length > 0 ? { setBonus: setNames.map((setName) => ({ name: setName })) } : {}),
    ...(augments === undefined ? {} : { augments })
  }
})

const dataWithItems = (
  items: readonly GearPlannerItem[],
  augments: GearPlannerData['augments'] = [],
  filigrees: readonly GearPlannerFiligree[] = [],
  filigreeSetDefinitions: readonly GearPlannerFiligreeSetDefinition[] = [],
  curses: GearPlannerData['curses'] = []
): GearPlannerData => ({
  ...data,
  items,
  augments,
  curses,
  filigrees,
  filigreeSetDefinitions,
  filigreeSetDefinitionByName: new Map(filigreeSetDefinitions.map((definition) => [definition.name, definition])),
  itemsBySlot: Object.fromEntries(
    allGearPlannerSlots.map((slot) => [slot, items.filter((plannerItem) => plannerItem.slot === slot)])
  ) as unknown as GearPlannerData['itemsBySlot'],
  normalizedItemCount: items.length
})

const renderReadyPage = async (plannerData: GearPlannerData, essence = essenceData) => {
  vi.mocked(loadGearPlannerData).mockResolvedValue(plannerData)
  const { loadEssenceCraftingData } = await import('../essenceCrafting/data.ts')
  vi.mocked(loadEssenceCraftingData).mockResolvedValue(essence)
  render(
    <MantineProvider env='test'>
      <TroveProvider>
        <GearPlannerPage />
      </TroveProvider>
    </MantineProvider>
  )
  await screen.findByRole('region', { name: 'Gear Planner workspace' })
}

beforeEach(() => {
  localStorage.setItem('gearPlannerInfoDismissed', 'true')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        return undefined
      }
      unobserve() {
        return undefined
      }
      disconnect() {
        return undefined
      }
    }
  )
})

afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  vi.unstubAllGlobals()
})

describe('GearPlannerPage', () => {
  it('can reveal gear outside the filters without changing the current search or level range', async () => {
    await renderReadyPage(
      dataWithItems([
        item('low', gearPlannerSlots.head, 'Quiet Helm', 10),
        item('high', gearPlannerSlots.head, 'Loud Helm', 20)
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    fireEvent.change(screen.getByLabelText('Maximum level'), { target: { value: '15' } })
    expect(screen.queryByRole('button', { name: 'Equip Loud Helm in Head' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 hidden by filters' }))
    expect(screen.getByRole('button', { name: 'Equip Loud Helm in Head' })).toBeTruthy()
    expect(screen.getByText('Outside filters')).toBeTruthy()
    expect(screen.getByLabelText('Maximum level')).toHaveProperty('value', '15')
    fireEvent.click(screen.getByRole('button', { name: 'Hide filtered results' }))
    expect(screen.queryByRole('button', { name: 'Equip Loud Helm in Head' })).toBeNull()
  })

  it('records equipment edits, supports undo and redo, and clears history only after confirming Clear setup', async () => {
    await renderReadyPage(dataWithItems([item('helm', gearPlannerSlots.head, 'Quiet Helm')]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Quiet Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Quiet Helm')

    fireEvent.click(within(screen.getByTestId('workspace-mobile-tools')).getByRole('button', { name: 'History' }))
    const history = await screen.findByRole('dialog', { name: 'History' })
    expect(within(history).getByText('Redo · Equipped Quiet Helm in Head · Default Setup')).toBeTruthy()
    fireEvent.click(within(history).getByRole('button', { name: 'Close workspace tool' }))

    fireEvent.click(screen.getByRole('button', { name: 'Setup actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clear setup…' }))
    let confirm = await screen.findByRole('dialog', { name: 'Clear setup?' })
    expect(confirm.textContent).toContain('clear this planner’s edit history')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(localStorage.getItem('yourddo:gear-planner:edit-history:v1')).toContain('Equipped Quiet Helm')

    fireEvent.click(screen.getByRole('button', { name: 'Setup actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clear setup…' }))
    confirm = await screen.findByRole('dialog', { name: 'Clear setup?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Clear setup' }))
    await waitFor(() => {
      expect(localStorage.getItem('yourddo:gear-planner:edit-history:v1')).toBeNull()
    })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Undo plan edit' }).disabled).toBe(true)
  })

  it('keeps farming checkmarks without showing the old drop location', async () => {
    const helm = item('helm', gearPlannerSlots.head, 'Helm of Fire & Ice')
    helm.source = { ...helm.source, dropLocations: [{ questWildernessChain: 'The Vault' }] }
    localStorage.setItem(
      'yourddo:farming-progress:default',
      JSON.stringify([JSON.stringify(['', helm.source.name, 'Farm', 'The Vault', 1, ['Head']])])
    )
    await renderReadyPage(dataWithItems([helm]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Helm of Fire & Ice' }))
    fireEvent.click(screen.getByRole('button', { name: 'Farming list' }))
    expect(await screen.findByText('Everything in this setup is accounted for.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'All items' }))
    const list = within(await screen.findByRole('region', { name: 'To farm' }))
    expect(list.queryByText('The Vault')).toBeNull()
    expect(list.getByRole('link', { name: 'Helm of Fire & Ice' }).getAttribute('href')).toBe(
      'https://ddocompendium.com/w/Helm%20of%20Fire%20%26%20Ice'
    )
    const checkbox = list.getByRole<HTMLInputElement>('checkbox', { name: 'Mark Helm of Fire & Ice complete' })
    expect(checkbox.checked).toBe(true)
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(false)
  })

  it('labels same-level gear changes with a distinguishing published effect or value', () => {
    const name = "Epic Treasure Hunter's Spyglass"
    const gear = (id: string, effect: string, modifier: number) => {
      const setup = createGearPlannerSetup('test', 'Test')
      setup.equipment.Trinket = item(id, 'Trinket', name, 20, [{ name: 'True Seeing' }, { name: effect, modifier }])
      return loadoutSnapshot(setup, 'Character', data, essenceData).Gear
    }
    const repair = gear('one', 'Repair', 5)
    for (const [effect, value] of [['Use Magic Device', 5], ['Repair', 7]] as const) {
      expect(comparisonRows(repair, gear('two', effect, value))[0]).toMatchObject({
        before: name + ' · Repair 5', after: name + ' · ' + effect + ' ' + String(value), changed: true
      })
    }
    expect(comparisonRows(repair, repair)[0]).toMatchObject({ before: name, after: name, changed: false })
  })

  it('distinguishes level variants and preserves unchanged gear in milestone comparisons', () => {
    const name = 'Ring of the Stalker'
    const snapshot = (id: string, ml: number) => {
      const setup = createGearPlannerSetup('test', 'Test')
      setup.equipment['First Finger'] = item(id, 'First Finger', name, ml)
      return loadoutSnapshot(setup, 'Character', data, essenceData).Gear
    }
    const early = snapshot('low', 3)
    expect(comparisonRows(early, snapshot('high', 15))).toMatchObject([
      { changed: true, before: name + ' (ML 3)', after: name + ' (ML 15)' }
    ])
    expect(comparisonRows(early, snapshot('low', 3))[0].changed).toBe(false)
    expect(comparisonRows(early, snapshot('different-id', 3))[0].changed).toBe(true)
  })

  it('saves and reapplies independent equipment snapshots to the same setup', async () => {
    const earlyHelm = item('early-helm', 'Head', 'Early Helm', 1, [], [], [{ augmentType: 'Blue' }])
    const diamond = { name: 'Balance Diamond', augmentType: 'Colorless', minLevel: 28, effectsAdded: [], source: { id: 123 } }
    const laterHelm = item('later-helm', 'Head', 'Later Helm', 25)
    const setup = createGearPlannerSetup('default', 'My Character')
    const other = createGearPlannerSetup('other', 'Other Character')
    setup.equipment.Head = earlyHelm
    setup.slottedAugments = { [earlyHelm.id]: { 0: diamond } }
    setup.maximumLevel = 32
    setup.character.focusStats = ['Charisma']
    localStorage.setItem(GEAR_PLANNER_STORAGE_KEY, JSON.stringify(
      createGearPlannerExport({ setups: [setup, other], activeSetupId: setup.id })
    ))
    await renderReadyPage(dataWithItems([earlyHelm, laterHelm], [diamond]))

    const openMilestones = () => fireEvent.click(screen.getByRole('button', { name: 'Level milestones' }))
    const save = (level: number) => {
      fireEvent.change(screen.getByRole('textbox', { name: 'Character level' }), { target: { value: String(level) } })
      fireEvent.click(screen.getByRole('button', { name: 'Save gear snapshot' }))
    }

    openMilestones()
    save(10)
    fireEvent.click(screen.getByRole('button', { name: /^Level 10/ }))
    expect(screen.getByText('Early Helm (ML 28)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change item' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Later Helm' }))
    openMilestones()
    save(30)
    fireEvent.click(screen.getByRole('button', { name: /^Level 30/ }))
    expect(screen.getByText('Early Helm → Later Helm')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))

    const apply = async (level: number) => {
      openMilestones()
      fireEvent.click(await screen.findByRole('button', { name: new RegExp('^Level ' + String(level)) }))
      fireEvent.click(await screen.findByRole('button', { name: 'Apply snapshot' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Level milestones' })).toBeNull()
      })
    }

    await apply(10)
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Early Helm')
    await waitFor(() => {
      const saved = parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? 'null'))
      expect(saved.activeSetupId).toBe(setup.id)
      expect(saved.setups[0]).toMatchObject({
        name: setup.name,
        maximumLevel: 32,
        character: { focusStats: ['Charisma'] },
        selectedAugments: [{ itemId: earlyHelm.id, augmentId: gearPlannerAugmentIdentity(diamond) }]
      })
    })

    await apply(30)
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Later Helm')
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Early Helm')

    fireEvent.click(screen.getByRole('tab', { name: other.name }))
    openMilestones()
    expect(screen.queryByRole('button', { name: /^Level 10/ })).toBeNull()
    save(10)
    expect(screen.getByRole('button', { name: /^Level 10/ })).toBeTruthy()
  })

  it('captures previously linked milestones and applies them to the active setup', async () => {
    const helm = item('legacy-helm', 'Head', 'Legacy Helm')
    const active = createGearPlannerSetup('default', 'My Character')
    const linked = createGearPlannerSetup('linked', 'Linked Gear')
    active.maximumLevel = 20
    active.character.focusStats = ['Charisma']
    linked.character.focusStats = ['Strength']
    linked.equipment.Head = helm
    localStorage.setItem(GEAR_PLANNER_STORAGE_KEY, JSON.stringify(
      createGearPlannerExport({ setups: [active, linked], activeSetupId: active.id })
    ))
    localStorage.setItem(milestoneStorageKey, JSON.stringify([{ level: 10, setupId: linked.id }]))
    await renderReadyPage(dataWithItems([helm]))
    fireEvent.click(screen.getByRole('button', { name: 'Level milestones' }))
    fireEvent.click(await screen.findByRole('button', { name: /Level 10 · Linked Gear/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Apply snapshot' }))
    expect(screen.getByRole('tab', { name: active.name }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Legacy Helm')
    await waitFor(() => {
      const saved = parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? 'null'))
      expect(saved.setups[0]).toMatchObject({
        id: active.id,
        maximumLevel: 20,
        character: { focusStats: ['Charisma'] },
        equipment: { Head: helm.id }
      })
    })
    expect(JSON.parse(localStorage.getItem(milestoneStorageKey) ?? 'null')).toMatchObject([
      { level: 10, setupId: linked.id, shared: true, snapshot: { setups: [{ equipment: { Head: helm.id } }] } }
    ])
  })

  it('totals remaining crafting steps against the selected Trove character and saves progress', async () => {
    const stock = new TroveSnapshot()
    stock.record('Magic Item Essence', 'Robin (Inventory)', 'Robin', 3, 'BtC')
    stock.record('Magic Item Essence', 'Shared Crafting Bank', '', 2, 'BtA')
    stock.record('Magic Item Essence', 'Dara (Bank)', 'Dara', 10, 'BtC')
    stock.record('Magic Item Essence', 'Dara (Inventory)', 'Dara', 1, undefined)
    localStorage.setItem(troveStorageKey, serializeTroveInventory(stock, '2026-11-27T12:00:00Z'))
    localStorage.setItem('yourddo:farming-character:default', JSON.stringify('Robin'))
    await renderReadyPage(dataWithItems([]))

    fireEvent.click(screen.getByRole('button', { name: 'Select Main Hand' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Essence Crafted Weapon (Melee)' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Prefix' }))
    fireEvent.click(await screen.findByRole('option', { name: /Split Prefix Test/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Farming list' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Crafting' }))

    const materials = () => within(screen.getByRole('region', { name: 'Materials for remaining steps' }))
    expect(materials().getAllByText('Magic Item Essence')).toHaveLength(1)
    expect(materials().getByText('20 needed')).toBeTruthy()
    expect(materials().getByText('5 usable')).toBeTruthy()
    expect(materials().getByText('14 missing')).toBeTruthy()
    expect(materials().getByText('1 unverified')).toBeTruthy()
    expect(materials().getByText('Character-bound on Dara (Bank)')).toBeTruthy()
    const steps = () => within(screen.getByRole('region', { name: 'Crafting steps' }))
    const expand = () => fireEvent.click(steps().getByRole('button', { name: /Essence Crafted Weapon/ }))
    const shard = () => steps().findByRole<HTMLInputElement>('checkbox', { name: /Minimum Level 1 shard/ })
    expand()
    fireEvent.click(await shard())
    expect(materials().getByText('10 needed')).toBeTruthy()
    expect(steps().getByText('1 / 2 complete')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: 'Unbound' }))
    expect(materials().getByText('120 needed')).toBeTruthy()
    expect((await shard()).checked).toBe(false)
    fireEvent.click(screen.getByRole('radio', { name: 'Gear' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Crafting' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Bound' }))
    expand()
    expect((await shard()).checked).toBe(true)
    expect(materials().getByText('10 needed')).toBeTruthy()
  })

  it('finds enchantments across slots and equips the result in its own slot', async () => {
    await renderReadyPage(
      dataWithItems([
        item('helm', gearPlannerSlots.head, 'Quiet Helm', 10, [{ name: 'Concentration' }]),
        item('neck', gearPlannerSlots.neck, 'Steady Pendant', 10, [{ name: 'Concentration' }]),
        item('other', gearPlannerSlots.eyes, 'Plain Goggles')
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'concentration' } })
    expect(screen.getByRole('button', { name: 'Equip Quiet Helm in Head' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Equip Plain Goggles in Eyes' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Equip Steady Pendant in Neck' }))
    expect(within(screen.getByTestId('gear-item-editor')).getByText('Steady Pendant')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Neck' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to results' }))
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Search items' }).value).toBe('concentration')
    expect(screen.queryByRole('button', { name: 'Equip Plain Goggles in Eyes' })).toBeNull()
  })

  it('filters Find Gear to items with a season-marked Trove copy', async () => {
    const season = 'The Court of Strahd'
    const inventory = new TroveSnapshot()
    inventory.isV5 = true
    inventory.record('Quiet Helm', 'Alt (Bank)', 'Alt', 1, 'BtA', 10, { effectNames: ['Symphony of the Fey'] })
    inventory.record('Fey Ring', 'Alt (Bank)', 'Alt', 1, 'BtA', 10, { effectNames: ['Symphony of the Fey'] })
    inventory.record('Quiet Helm', 'Shared Bank', '', 1, 'BtA', 10, { effectNames: [season] })
    inventory.record('Plain Goggles', 'Shared Bank', '', 1, 'BtA', 10)
    localStorage.setItem(troveStorageKey, serializeTroveInventory(inventory, '2026-12-07'))
    await renderReadyPage(dataWithItems([
      item('helm', 'Head', 'Quiet Helm'), item('ring', 'First Finger', 'Fey Ring'), item('eyes', 'Eyes', 'Plain Goggles')
    ]))
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    const browser = within(screen.getByTestId('gear-item-browser'))
    fireEvent.click(browser.getByRole('button', { name: 'Filters' }))
    fireEvent.click(browser.getByRole('checkbox', { name: 'Show owned items only' }))
    expect(browser.getByText('Plain Goggles')).toBeTruthy()
    fireEvent.click(browser.getByRole('combobox', { name: 'Hardcore season' }))
    fireEvent.click(screen.getByRole('option', { name: season }))
    expect(browser.getByText('Trove copy · ' + season)).toBeTruthy()
    expect(browser.getByRole('button', { name: 'Equip Quiet Helm in Head' })).toBeTruthy()
    expect(browser.queryByText('Plain Goggles')).toBeNull()
    expect(browser.queryByText('Fey Ring')).toBeNull()
    expect(browser.queryByText('Alt (Bank)')).toBeNull()
    fireEvent.click(browser.getByRole('button', { name: 'Remove filter: ' + season }))
    expect(browser.getByText('Plain Goggles')).toBeTruthy()
  })

  it('lists each ring record once and equips it on either finger from the same search', async () => {
    const rings = [1, 2].flatMap((catalogId) => (['First Finger', 'Second Finger'] as const).map((slot) => {
      const ring = item(String(catalogId) + slot, slot, 'Deathwarden', 10, [{ name: 'Deathblock' }], ['Mists'])
      return { ...ring, source: { ...ring.source, catalogId } }
    }))
    await renderReadyPage(dataWithItems(rings))
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Mists' } })
    const browser = within(screen.getByTestId('gear-item-browser'))
    expect(browser.getByText('2 items')).toBeTruthy()
    expect(browser.getAllByText('Deathwarden')).toHaveLength(2)
    expect(browser.getAllByLabelText('Deathwarden enchantments')).toHaveLength(2)
    const first = 'Equip to First Finger: Deathwarden'
    const second = 'Equip to Second Finger: Deathwarden'
    fireEvent.click(browser.getAllByRole('button', { name: second })[1])
    expect(screen.getByTestId('gear-slot-Second Finger').textContent).toContain('Deathwarden')
    fireEvent.click(screen.getByRole('button', { name: 'Back to results' }))
    fireEvent.click(browser.getAllByRole('button', { name: first })[0])
    expect(screen.getByTestId('gear-slot-First Finger').textContent).toContain('Deathwarden')
    expect(screen.getByTestId('gear-slot-Second Finger').textContent).toContain('Deathwarden')
  })

  it('hides filled destinations in Find Gear while keeping the other finger available', async () => {
    const rings = (['First Finger', 'Second Finger'] as const).map((slot) => item(slot, slot, 'Mists Ring'))
    const hats = [item('low', 'Head', 'Mists Helm'), item('high', 'Head', 'Mists Crown', 20)]
    await renderReadyPage(dataWithItems([...rings, ...hats, item('neck', 'Neck', 'Mists Pendant', 20)]))
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Select Head')
    expect(screen.queryByRole('checkbox', { name: 'Hide filled slots' })).toBeNull()
    click('Equip Mists Helm')
    click('Select First Finger')
    click('Equip Mists Ring')
    click('Find gear')
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Mists' } })
    const browser = within(screen.getByTestId('gear-item-browser'))
    expect(browser.getByText('4 items')).toBeTruthy()
    const toggle = () => fireEvent.click(browser.getByRole('checkbox', { name: 'Hide filled slots' }))
    toggle()
    expect(browser.getByText('2 items')).toBeTruthy()
    expect(browser.queryByText('Mists Helm')).toBeNull()
    expect(browser.queryByRole('button', { name: 'Equip to First Finger: Mists Ring' })).toBeNull()
    fireEvent.change(browser.getByLabelText('Maximum level'), { target: { value: '15' } })
    click('Show 1 hidden by filters')
    expect(browser.getByText('Mists Pendant')).toBeTruthy()
    expect(browser.queryByText('Mists Crown')).toBeNull()
    click('Hide filtered results')
    click('Equip to Second Finger: Mists Ring')
    click('Back to results')
    expect(browser.getByText('0 items')).toBeTruthy()
    toggle()
    expect(browser.getByText('2 items')).toBeTruthy()
    expect(browser.getByRole('button', { name: 'Equip to First Finger: Mists Ring' })).toBeTruthy()
  })

  it('groups dual-wield weapons, preserves hand restrictions, and hides occupied hand destinations', async () => {
    const blades = (['Main Hand', 'Off Hand'] as const).map((slot) => {
      const blade = item('blade-' + slot, slot, 'Practice Dagger')
      return { ...blade, source: { ...blade.source, type: 'Dagger', catalogId: 37 } }
    })
    const greatsword = { ...item('greatsword', 'Main Hand', 'Practice Greatsword'), sourceFile: 'greatSword.json' }
    const shield = item('shield', 'Off Hand', 'Practice Shield')
    await renderReadyPage(dataWithItems([...blades, greatsword, shield]))
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Find gear')
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Practice' } })
    const browser = within(screen.getByTestId('gear-item-browser'))
    expect(browser.getByText('3 items')).toBeTruthy()
    expect(browser.getAllByText('Practice Dagger')).toHaveLength(1)
    for (const name of ['Practice Dagger', 'Practice Greatsword', 'Practice Shield']) {
      const actions = browser.getByRole('group', { name: 'Equip options for ' + name })
      const card = actions.closest('li')
      expect(card?.children[1]).toBe(actions)
      expect(within(actions).getAllByRole('button')).toHaveLength(name === 'Practice Dagger' ? 2 : 1)
    }
    expect(browser.getByRole('button', { name: 'Equip Practice Shield in Off Hand' })).toBeTruthy()
    expect(browser.getByRole('button', { name: 'Equip to Off Hand: Practice Dagger' })).toBeTruthy()
    click('Equip Practice Greatsword in Main Hand')
    click('Back to results')
    expect(browser.queryByRole('button', { name: 'Equip to Off Hand: Practice Dagger' })).toBeNull()
    expect(browser.queryByText('Practice Shield')).toBeNull()
    click('Equip to Main Hand: Practice Dagger')
    click('Back to results')
    fireEvent.click(browser.getByRole('checkbox', { name: 'Hide filled slots' }))
    expect(browser.queryByRole('button', { name: 'Equip to Main Hand: Practice Dagger' })).toBeNull()
    click('Equip to Off Hand: Practice Dagger')
    click('Back to results')
    expect(browser.getByText('0 items')).toBeTruthy()
    for (const slot of ['Main Hand', 'Off Hand']) {
      expect(screen.getByTestId('gear-slot-' + slot).textContent).toContain('Practice Dagger')
    }
  })

  it('previews the level range during a drag and saves once on release', async () => {
    await renderReadyPage(dataWithItems([]))
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    const range = within(screen.getByRole('group', { name: 'Gear level range' }))
    const minimum = range.getByLabelText<HTMLSelectElement>('Minimum level')
    const thumb = range.getByRole('slider', { name: 'Adjust minimum level' })
    const geometry = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 350, 20))
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    const setupWrites = () => writes.mock.calls.filter(([key]) => key === GEAR_PLANNER_STORAGE_KEY)
    try {
      fireEvent.mouseDown(thumb, { clientX: 50 })
      await waitFor(() => {
        expect(minimum.value).toBe('6')
      })
      fireEvent.mouseMove(document, { clientX: 100 })
      await waitFor(() => {
        expect(minimum.value).toBe('11')
      })
      expect(setupWrites()).toHaveLength(0)
      fireEvent.mouseUp(document)
      await waitFor(() => {
        expect(setupWrites()).toHaveLength(1)
      })
      expect(minimum.value).toBe('11')
    } finally {
      geometry.mockRestore()
      writes.mockRestore()
    }
  })

  it('uses the Character Setup level range in Find Gear', async () => {
    await renderReadyPage(
      dataWithItems([item('head', 'Head', 'Summer Helm', 10), item('neck', 'Neck', 'Spring Pendant', 20)])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    const range = within(screen.getByRole('group', { name: 'Gear level range' }))
    fireEvent.change(range.getByLabelText('Minimum level'), { target: { value: '8' } })
    expect(range.getByRole('slider', { name: 'Adjust minimum level' }).getAttribute('aria-valuenow')).toBe('8')
    fireEvent.change(range.getByLabelText('Maximum level'), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    expect(await screen.findByText('Summer Helm')).toBeTruthy()
    expect(screen.queryByText('Spring Pendant')).toBeNull()
  })

  it('fills the first Find Gear page at ML 19–22 and orders revealed items by ownership', async () => {
    localStorage.setItem(troveStorageKey, JSON.stringify(['banked helm']))
    await renderReadyPage(dataWithItems([
      item('other', 'Head', 'Higher Helm', 28),
      item('owned', 'Head', 'Banked Helm', 12),
      ...Array.from({ length: 10 }, (_, i) => item('neck-' + String(i), 'Neck', 'Pendant ' + String(i), 19))
    ]))
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    const range = within(screen.getByRole('group', { name: 'Gear level range' }))
    fireEvent.change(range.getByLabelText('Minimum level'), { target: { value: '19' } })
    fireEvent.change(range.getByLabelText('Maximum level'), { target: { value: '22' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    const browser = within(screen.getByTestId('gear-item-browser'))
    expect(await browser.findByText('Pendant 9')).toBeTruthy()
    expect(browser.queryByText('Higher Helm')).toBeNull()
    fireEvent.click(browser.getByRole('button', { name: 'Show 2 hidden by filters' }))
    expect(browser.getAllByText(/^(Banked|Higher) Helm$/).map((node) => node.textContent)).toEqual([
      'Banked Helm', 'Higher Helm'
    ])
  })

  it.each(['Find gear', 'Select Head'])('keeps revealed results in the selected set in %s', async (open) => {
    await renderReadyPage(
      dataWithItems([
        item('low', 'Head', 'Quiet Helm', 10, [], ['Winter']),
        item('high', open === 'Find gear' ? 'Neck' : 'Head', 'Frost Guard', 20, [], ['Winter']),
        item('other', 'Head', 'Winter Impostor', 10, [], ['Summer']),
        item('plain', 'Head', 'Plain Helm')
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: open }))
    const browser = within(screen.getByTestId('gear-item-browser'))
    fireEvent.click(browser.getByRole('combobox', { name: 'Item set' }))
    fireEvent.click(screen.getByRole('option', { name: 'Winter' }))
    expect(browser.getByText('Quiet Helm')).toBeTruthy()
    expect(browser.queryByRole('button', { name: /hidden by filters/ })).toBeNull()
    fireEvent.change(browser.getByLabelText('Maximum level'), { target: { value: '15' } })
    expect(browser.queryByText('Frost Guard')).toBeNull()
    fireEvent.click(browser.getByRole('button', { name: 'Show 1 hidden by filters' }))
    expect(browser.getByText('Frost Guard')).toBeTruthy()
    expect(browser.queryByText('Winter Impostor')).toBeNull()
    expect(browser.queryByText('Plain Helm')).toBeNull()
    if (open === 'Find gear') {
      fireEvent.click(browser.getByRole('combobox', { name: 'Equipment slot' }))
      fireEvent.click(screen.getByRole('option', { name: 'Head' }))
      expect(browser.getByRole('combobox', { name: 'Item set' })).toHaveProperty('value', 'Winter')
      expect(browser.queryByText('Winter Impostor')).toBeNull()
    }
  })

  it('resets revealed results when switching sets and restores other items when clearing the set', async () => {
    await renderReadyPage(
      dataWithItems([
        item('winter', 'Head', 'Frost Helm', 10, [], ['Winter']),
        item('summer', 'Feet', 'Sun Boots', 10, [], ['Summer']),
        item('shared', 'Neck', 'Seasonal Pendant', 20, [], ['Winter', 'Summer']),
        item('plain', 'Head', 'Plain Helm')
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    const browser = within(screen.getByTestId('gear-item-browser'))
    const chooseSet = (name: string) => {
      fireEvent.click(browser.getByRole('combobox', { name: 'Item set' }))
      fireEvent.click(screen.getByRole('option', { name }))
    }
    fireEvent.change(browser.getByLabelText('Maximum level'), { target: { value: '15' } })
    chooseSet('Winter')
    fireEvent.click(browser.getByRole('button', { name: 'Show 1 hidden by filters' }))
    expect(browser.getByText('Seasonal Pendant')).toBeTruthy()
    chooseSet('Summer')
    expect(browser.queryByText('Seasonal Pendant')).toBeNull()
    expect(browser.queryByText('Frost Helm')).toBeNull()
    expect(browser.getByText('Sun Boots')).toBeTruthy()
    fireEvent.click(browser.getByRole('button', { name: 'Remove filter: Summer' }))
    expect(browser.getByText('Plain Helm')).toBeTruthy()
    expect(browser.getByText('Frost Helm')).toBeTruthy()
    expect(browser.queryByText('Seasonal Pendant')).toBeNull()
  })

  it('limits equipment and augment set choices to the inclusive level range', async () => {
    const augment = {
      name: 'Winter Crystal',
      augmentType: 'Blue',
      minLevel: 15,
      effectsAdded: [],
      setBonus: [{ name: 'Winter' }],
      source: { name: 'Winter Crystal', augmentType: 'Blue', minLevel: 15, effectsAdded: [] }
    }
    await renderReadyPage(
      dataWithItems(
        [
          item('head', 'Head', 'Summer Helm', 10, [], ['Summer']),
          item('neck', 'Neck', 'Spring Pendant', 20, [], ['Spring'])
        ],
        [augment]
      )
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    const picker = screen.getByRole<HTMLInputElement>('combobox', { name: 'Item set' })
    fireEvent.click(picker)
    fireEvent.click(screen.getByRole('option', { name: 'Spring' }))
    fireEvent.change(screen.getByLabelText('Maximum level'), { target: { value: '15' } })
    expect(picker.value).toBe('')
    fireEvent.change(screen.getByLabelText('ML'), { target: { value: '10' } })
    fireEvent.click(picker)
    expect(screen.queryByRole('option', { name: 'Spring' })).toBeNull()
    expect(screen.getByRole('option', { name: 'Summer' })).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: 'Winter' }))
    fireEvent.change(screen.getByLabelText('Maximum level'), { target: { value: '14' } })
    fireEvent.click(picker)
    expect(screen.queryByRole('option', { name: 'Winter' })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: 'Summer' }))
    fireEvent.change(screen.getByLabelText('ML'), { target: { value: '11' } })
    expect(picker.value).toBe('')
    fireEvent.click(picker)
    expect(screen.queryByRole('option', { name: 'Summer' })).toBeNull()
  })

  it('opens exact searches from equipped and missing bonuses, and retargets an open finder from a set', async () => {
    const e = (name: string, bonus: string) => ({ name, bonus, modifier: 2 })
    await renderReadyPage(
      dataWithItems([
        item(
          'head',
          'Head',
          'Quiet Helm',
          10,
          [e('Strength', 'Enhancement'), e('Light Spell Power', 'Quality')],
          ['Winter']
        ),
        item('neck', 'Neck', 'Insight Pendant', 10, [e('Strength', 'Insight')], ['Winter']),
        item('cloak', 'Cloak', 'Strength Cloak', 10, [e('Strength Skills', 'Insight'), e('Strength', 'Quality')]),
        item('feet', 'Feet', 'Other Boots', 37, [e('Strength', 'Profane')])
      ])
    )
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Select Head')
    click('Winter')
    expect(screen.getByRole('button', { name: 'Equip Insight Pendant in Neck' })).toBeTruthy()
    click('Equip Quiet Helm in Head')
    click('Winter')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Item set' }).value).toBe('Winter')
    click('Enchantments')
    expect(screen.queryByRole('button', { name: 'Find Strength with Profane bonus' })).toBeNull()
    click('Find Strength with Insight bonus')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Exact enchantment' }).value).toBe('Strength')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Enchantment bonus type' }).value).toBe('Insight')
    expect(screen.getByRole('button', { name: 'Equip Insight Pendant in Neck' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Equip Strength Cloak in Cloak' })).toBeNull()
    click('Clear search')
    const search = screen.getByRole<HTMLInputElement>('textbox', { name: 'Search items' })
    expect(search.value).toBe('')
    expect(document.activeElement).toBe(search)
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Enchantment bonus type' }).value).toBe('Insight')
    expect(screen.getByRole('button', { name: 'Equip Strength Cloak in Cloak' })).toBeTruthy()
    click('Enchantments')
    click('Find Strength with Enhancement bonus')
    expect(screen.getByRole('button', { name: 'Equip Quiet Helm in Head' })).toBeTruthy()
    click('Enchantments')
    click('Find gear with Strength')
    expect(screen.getByRole('button', { name: 'Equip Strength Cloak in Cloak' })).toBeTruthy()
    click('Enchantments')
    click('Find Light Spell Power with Enhancement bonus')
    expect(screen.getAllByText('Craftable prefix · Split Prefix Test').length).toBeGreaterThan(0)
    click('Set Bonuses')
    click('Find members of Winter')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Item set' }).value).toBe('Winter')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Search items' }).value).toBe('')
    expect(screen.queryByRole('button', { name: 'Equip Strength Cloak in Cloak' })).toBeNull()
    click('Equip Insight Pendant in Neck')
    expect(within(screen.getByTestId('gear-item-editor')).getByText('Insight Pendant')).toBeTruthy()
  })

  it('previews materials, sockets, set crafting options and slot-specific equipped status in both browsers', async () => {
    const ring = item(
      'ring-1',
      gearPlannerSlots.firstFinger,
      'Test Ring',
      10,
      [{ name: 'Lost Purpose' }],
      ['Winter'],
      [{ augmentType: 'Blue Slot' }, { augmentType: 'Blue' }, { augmentType: 'Moon' }]
    )
    ring.source = {
      ...ring.source,
      material: 'Silver',
      discrepancyNotes: ['The description lists 15%. The in-game value is 30%.'],
      catalogId: 123,
      dropLocations: [
        { sourceType: 'CraftOnlyItem', isCraftOnly: true },
        { sourceType: 'Crafting', craftingLocation: 'The Twelve' },
        { sourceType: 'Crafting', craftingLocation: 'The Twelve' }
      ]
    }
    await renderReadyPage(
      dataWithItems([
        ring,
        { ...ring, id: 'ring-2', slot: gearPlannerSlots.secondFinger },
        item('alternate', ring.slot, 'Alternate Ring', 10, [], ['Winter', 'Summer'])
      ])
    )
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    const row = (button: string) => {
      const result = screen.getByRole('button', { name: button }).closest('li')
      if (!result) throw new Error('Missing result card for ' + button)
      return within(result)
    }
    click('Select ' + ring.slot)
    const slotResult = row('Equip Test Ring')
    expect(slotResult.getByRole('link', { name: 'DDO Compendium' }).getAttribute('href')).toBe(
      'https://ddocompendium.com/w/Test%20Ring'
    )
    expect(slotResult.getByLabelText('Known in-game discrepancies').textContent).toContain('30%')
    expect(slotResult.getByText('Material · Silver (metal)')).toBeTruthy()
    expect(slotResult.getAllByText('Blue')).toHaveLength(2)
    expect(slotResult.getByText('Moon')).toBeTruthy()
    expect(slotResult.queryByText('Crafted at The Twelve')).toBeNull()
    expect(slotResult.getByText('Set via Lost Purpose')).toBeTruthy()
    expect(slotResult.queryByText('Equipped')).toBeNull()
    click('Equip Test Ring')
    expect(
      within(screen.getByTestId('gear-item-editor')).getByRole('link', { name: 'DDO Compendium' }).getAttribute('href')
    ).toBe('https://ddocompendium.com/w/Test%20Ring')
    expect(within(screen.getByTestId('gear-item-editor')).getByText('Material · Silver (metal)')).toBeTruthy()
    expect(
      within(screen.getByTestId('gear-item-editor')).getByLabelText('Known in-game discrepancies').textContent
    ).toContain('30%')
    click('Find gear')
    const equipped = () => row('Equip to First Finger: Test Ring')
    const finger = (slot: string) => within(equipped().getByRole('group', { name: slot }))
    expect(finger('First Finger').getByText('Currently equipped')).toBeTruthy()
    expect(equipped().getByText('Material · Silver (metal)')).toBeTruthy()
    expect(finger('Second Finger').queryByText('Currently equipped')).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: 'Item set' }))
    fireEvent.click(screen.getByRole('option', { name: 'Winter' }))
    expect(equipped().queryByText('Set via Lost Purpose')).toBeNull()
    const alternate = () => row('Equip to First Finger: Alternate Ring')
    expect(alternate().getByText('Replaces Test Ring · Member of Winter')).toBeTruthy()
    expect(finger('Second Finger').getByText('Empty slot')).toBeTruthy()
    fireEvent.click(alternate().getByRole('button', { name: 'Winter' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Item set' }))
    fireEvent.click(screen.getByRole('option', { name: 'Summer' }))
    expect(alternate().getByText('Replaces Test Ring · Outside Summer')).toBeTruthy()
  })

  it('shows all candidate effects inline in both browsers and highlights matching enchantments', async () => {
    const bonus = 'Enhancement'
    await renderReadyPage(
      dataWithItems([
        item('helm', gearPlannerSlots.head, 'Quiet Helm', 10, [
          { name: 'Strength', bonus, modifier: '+4' },
          { name: 'Accuracy', bonus, modifier: '+8%' }
        ]),
        item('neck', gearPlannerSlots.neck, 'Old Pendant', 10, [{ name: 'Wisdom', bonus, modifier: '+8' }]),
        item('other', gearPlannerSlots.neck, 'New Pendant', 10, [
          { name: 'Strength', bonus, modifier: '+6' },
          { name: 'Accuracy', bonus, modifier: '+8%' },
          { name: 'Wisdom', bonus, modifier: '+3' }
        ])
      ])
    )
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Select Head')
    click('Equip Quiet Helm')
    click('Select Neck')
    click('Equip Old Pendant')
    click('Change item')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show conflicting or lesser items' }))
    const sheet = within(screen.getByRole('group', { name: 'New Pendant enchantments' }))
    expect(sheet.getByText('Enhancement')).toBeTruthy()
    expect(sheet.getByText('Upgrade from +4').parentElement?.textContent).toContain('+6')
    expect(sheet.getByText('Matches equipped +8%')).toBeTruthy()
    expect(sheet.getByText('Wisdom').nextElementSibling?.textContent).toBe('+3')
    expect(screen.getByTestId('gear-slot-Neck').textContent).toContain('Old Pendant')
    expect(screen.getByRole('group', { name: 'Old Pendant enchantments' })).toBeTruthy()
    click('Find gear')
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'stren' } })
    expect(within(screen.getByRole('group', { name: 'New Pendant enchantments' })).getByText('Strength').tagName).toBe(
      'MARK'
    )
    expect(within(screen.getByRole('group', { name: 'New Pendant enchantments' })).getAllByRole('term')).toHaveLength(3)
  })

  it('collapses one candidate independently and remembers it while filtering', async () => {
    await renderReadyPage(
      dataWithItems([
        item('quiet', gearPlannerSlots.head, 'Quiet Helm', 10, [{ name: 'Wisdom' }]),
        item('keen', gearPlannerSlots.head, 'Keen Helm', 10, [{ name: 'Accuracy' }]),
        item('plain', gearPlannerSlots.head, 'Plain Helm')
      ])
    )
    const button = (name: string) => screen.getByRole('button', { name })
    fireEvent.click(button('Select Head'))
    const toggle = button('Collapse enchantments for Quiet Helm in Head')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')?.textContent).toContain('Wisdom')
    fireEvent.click(toggle)
    expect(screen.queryByRole('group', { name: 'Quiet Helm enchantments' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Keen Helm enchantments' })).toBeTruthy()
    expect(button('Equip Quiet Helm')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /enchantments for Plain Helm/ })).toBeNull()
    const search = screen.getByLabelText('Search items')
    fireEvent.change(search, { target: { value: 'keen' } })
    fireEvent.change(search, { target: { value: '' } })
    const expand = button('Expand enchantments for Quiet Helm in Head')
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(expand)
    expect(screen.getByRole('group', { name: 'Quiet Helm enchantments' })).toBeTruthy()
  })

  it('groups equal school bonuses while preserving different values, comparison notes and search matches', async () => {
    const school = (name: string, modifier: string) => ({ name: 'Spell DC: ' + name, modifier, bonus: 'Equipment' })
    await renderReadyPage(
      dataWithItems([
        item('goggles', gearPlannerSlots.eyes, 'Focus Goggles', 10, [school('Illusion', '+2')]),
        item('helm', gearPlannerSlots.head, 'Spell Helm', 10, [
          school('Illusion', '+4'),
          school('Evocation', '+4'),
          school('Abjuration', '+4'),
          school('Conjuration', '+6'),
          { name: 'True Seeing' }
        ])
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Equip Focus Goggles' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'abjuration' } })
    const sheet = within(screen.getByRole('group', { name: 'Spell Helm enchantments' }))
    const terms = sheet.getAllByRole('term')
    expect(terms).toHaveLength(4)
    expect(terms[0].textContent).toBe('Spell DC: Illusion')
    expect(terms[0].nextElementSibling?.textContent).toContain('Upgrade from +2')
    expect(terms[1].textContent).toContain('Evocation, Abjuration')
    expect(terms[1].nextElementSibling?.textContent).toBe('+4')
    expect(sheet.getByText('Abjuration').tagName).toBe('MARK')
    expect(sheet.getByText('Spell DC: Conjuration').nextElementSibling?.textContent).toBe('+6')
    expect(sheet.getByText('True Seeing')).toBeTruthy()
  })

  it('omits drop locations and collapses equipped details individually or across the loadout', async () => {
    const helm = item('helm', gearPlannerSlots.head, 'Quiet Helm')
    const quest = {
      questWildernessChain: 'The Cove (Heroic)',
      titleForLink: 'The Cove',
      difficulty: 'Heroic',
      whichChestPerson: 'End Chest'
    }
    await renderReadyPage(
      dataWithItems([
        {
          ...helm,
          source: {
            ...helm.source,
            dropLocations: [
              quest,
              quest,
              { isCraftOnly: true },
              { sourceType: 'RaidRune' },
              { questWildernessChain: 4 }
            ]
          }
        },
        item('neck', gearPlannerSlots.neck, 'Old Pendant')
      ])
    )
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Select Head')
    click('Equip Quiet Helm')
    expect(screen.queryByText('The Cove (Heroic)')).toBeNull()
    expect(screen.queryByText('End Chest', { exact: false })).toBeNull()
    click('Select Neck')
    click('Equip Old Pendant')
    click('Collapse all')
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Quiet Helm')
    expect(screen.getByRole('button', { name: 'Expand details' }).getAttribute('aria-expanded')).toBe('false')
    click('Select Head')
    expect(screen.queryByRole('list', { name: 'Drop locations' })).toBeNull()
    click('Expand details')
    expect(screen.getByRole('button', { name: 'Collapse details' }).getAttribute('aria-expanded')).toBe('true')
    click('Select Neck')
    expect(screen.getByRole('button', { name: 'Expand details' })).toBeTruthy()
    click('Collapse all')
    click('Expand all')
    expect(screen.getByRole('button', { name: 'Collapse details' })).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Drop locations' })).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'Grid' }))
    click('Collapse all')
    expect(screen.getAllByRole('button', { name: 'Expand details' })).toHaveLength(2)
    click('Expand all')
    expect(screen.getAllByRole('button', { name: 'Collapse details' })).toHaveLength(2)
  })

  it('scopes restored ownership badges to the server in an older equipped setup', async () => {
    const helm = item('helm', 'Head', 'Quiet Helm')
    const stock = new TroveSnapshot()
    stock.server = 'moonsea'
    stock.record('Quiet Helm', 'Shared Bank', '', 1, 'BtA')
    localStorage.setItem(troveStorageKey, serializeTroveInventory(stock, '2026-12-01T12:00:00Z'))
    const state = createDefaultGearPlannerState()
    const setup = createGearPlannerSetup('trove-equipped:["cormyr","finch"]:one', 'Cormyr Finch')
    setup.equipment.Head = helm
    const exported = createGearPlannerExport({ setups: [...state.setups, setup], activeSetupId: setup.id })
    localStorage.setItem(GEAR_PLANNER_STORAGE_KEY, JSON.stringify(exported))
    await renderReadyPage(dataWithItems([helm]))
    expect(await screen.findByText(/Import Trove for cormyr to check ownership/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    expect(screen.queryByText('Shared Bank')).toBeNull()
    expect(readTroveInventory().server).toBe('moonsea')
    fireEvent.click(screen.getByRole('tab', { name: /Default Setup/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    expect(await screen.findByText('Shared Bank')).toBeTruthy()
  })

  it('preserves Trove owners in inventory search, the equipped editor, and browser storage', async () => {
    await renderReadyPage(dataWithItems([item('helm', gearPlannerSlots.head, 'Quiet Helm')]))
    fireEvent.click(screen.getByRole('button', { name: 'Import Trove' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'DH Trove Import' }))
    fireEvent.click(dialog.getByLabelText('Legacy CSV'))
    const input = document.querySelector('input[accept=".csv,text/csv"]')
    if (!input) throw new Error('Missing CSV input')
    const csv =
      'Name,Quantity,Character,Location\nQuiet Helm,1,Robin,Bank\nQuiet Helm,2,—,SharedBank\nQuiet Helm,1,Robin,Bank'
    const file = new File([csv], 'Inventory.csv')
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(csv) })
    fireEvent.change(input, { target: { files: [file] } })
    await dialog.findByText(/Inventory updated/)
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('button', { name: 'Import Trove' }).getAttribute('aria-description')).toMatch(
      /^1 distinct item loaded · Last imported /
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    const label = 'Robin (Bank)'
    expect(await screen.findByText(label)).toBeTruthy()
    expect(screen.getByText('Owned').closest('.mantine-Badge-root')).toBeTruthy()
    fireEvent.click(screen.getByText('+1 more'))
    expect(screen.getByText('Shared Bank').closest('details')?.open).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Equip Quiet Helm in Head' }))
    expect(within(screen.getByTestId('gear-item-editor')).getByText(label)).toBeTruthy()
    expect(readTroveInventory().get('quiet helm')).toEqual(['Robin (Bank)', 'Shared Bank'])
  })

  it('creates only the selected Trove v5 setups and reuses an identical import', async () => {
    const items = [
      item('helm', gearPlannerSlots.head, 'Quiet Helm', 10),
      {
        ...item('epic-helm', gearPlannerSlots.head, 'Quiet Helm', 20),
        source: { name: 'Quiet Helm', type: 'Helmet', minLevel: 20, augments: [{ augmentType: 'Green' }] }
      },
      item('first-ring', gearPlannerSlots.firstFinger, 'Quiet Ring'),
      item('second-ring', gearPlannerSlots.secondFinger, 'Quiet Ring'),
      item('spare', gearPlannerSlots.eyes, 'Spare Goggles')
    ]
    const snapshot = (fileName: string, payload: unknown) => {
      const contents = JSON.stringify(payload)
      const file = new File([contents], fileName)
      Object.defineProperty(file, 'text', { value: () => Promise.resolve(contents) })
      return file
    }
    const files = [
      snapshot('robin-inventory.json', {
        Name: 'Robin',
        Inventory: [
          {
            Name: 'Quiet Helm',
            Container: 'Equipped',
            EquipsTo: ['Head'],
            MinimumLevel: 20,
            Effects: [{ Name: 'Mythic Head Boost +1' }],
            AugmentSlots: [{ Name: 'Green Augment Slot', Effect: { Name: 'Topaz of Electric Resistance 10' } }]
          },
          { Name: 'Quiet Ring', Container: 'Equipped', EquipsTo: ['Finger2'] },
          { Name: 'Unknown Gear', Container: 'Equipped', EquipsTo: ['Neck'] },
          { Name: 'Spare Goggles', Container: 'Inventory' }
        ]
      }),
      snapshot('dara-inventory.json', {
        Inventory: [{ CharacterName: 'Dara', Name: 'Quiet Helm', Container: 'Equipped', MinLevel: 10 }]
      })
    ]
    await renderReadyPage(
      dataWithItems(items, [
        {
          name: 'Topaz of Electric Resistance 10',
          augmentType: 'Yellow',
          minLevel: 1,
          effectsAdded: [{ name: 'Electric Resistance', modifier: 10 }],
          source: { id: 491 }
        }
      ])
    )
    const upload = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import Trove' }))
      const dialog = await screen.findByRole('dialog', { name: 'DH Trove Import' })
      const input = dialog.querySelector('input[accept=".json,application/json"]')
      if (!input) throw new Error('Missing Trove JSON input')
      fireEvent.change(input, { target: { files } })
      return within(await screen.findByRole('dialog', { name: 'Create Equipped setups' }))
    }

    const skipped = await upload()
    expect(skipped.getByRole<HTMLButtonElement>('button', { name: 'Create setups' }).disabled).toBe(true)
    expect(screen.queryByRole('tab', { name: /Equipped ·/ })).toBeNull()
    fireEvent.click(skipped.getByRole('button', { name: 'Skip setup creation' }))
    expect(readTroveInventory().has('spare goggles')).toBe(true)
    expect(screen.queryByRole('tab', { name: /Equipped ·/ })).toBeNull()

    const picker = await upload()
    fireEvent.change(picker.getByRole('textbox', { name: 'Search Trove characters' }), {
      target: { value: 'rob' }
    })
    expect(picker.queryByRole('checkbox', { name: 'Dara' })).toBeNull()
    expect(picker.getByText(/1 with boosts or upgrades · 1 slotted augment/)).toBeTruthy()
    const details = picker.getByText('Upgrades and augments')
    fireEvent.click(details)
    expect(details.closest('details')?.open).toBe(true)
    expect(picker.getByText('Mythic Head Boost +1')).toBeTruthy()
    expect(picker.getByText('Green Augment Slot · Topaz of Electric Resistance 10')).toBeTruthy()
    expect(picker.getByRole<HTMLButtonElement>('button', { name: 'Create setups' }).disabled).toBe(true)
    fireEvent.click(picker.getByRole('checkbox', { name: 'Robin' }))
    fireEvent.click(picker.getByRole('button', { name: 'Create 1 setup' }))
    expect(await screen.findByText('Equipped setup ready for 1 character.')).toBeTruthy()
    fireEvent.click(screen.getByText('1 equipped item needs review'))
    expect(screen.getByText('Robin · Unknown Gear · Item not found in the catalog')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Default Setup' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Equipped · Robin' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('tab', { name: 'Equipped · Dara' })).toBeNull()
    expect(screen.getByTestId('gear-slot-Second Finger').textContent).toContain('Quiet Ring')
    expect(screen.getByTestId('gear-slot-First Finger').textContent).not.toContain('Quiet Ring')
    expect(screen.getByTestId('gear-slot-Eyes').textContent).not.toContain('Spare Goggles')
    expect(readTroveInventory().has('spare goggles')).toBe(true)
    await waitFor(() => {
      const saved = localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? ''
      expect(saved).toContain('epic-helm')
      expect(saved).toContain('augment:491')
      expect(saved).toContain('mythic')
    })
    const repeat = await upload()
    fireEvent.click(repeat.getByRole('checkbox', { name: 'Robin' }))
    fireEvent.click(repeat.getByRole('button', { name: 'Create 1 setup' }))
    expect(screen.getAllByRole('tab', { name: /Equipped ·/ })).toHaveLength(1)
    await waitFor(() => {
      expect(localStorage.getItem(pendingTroveEquippedKey)).toBe('[]')
    })
  })

  it('waits for confirmation before creating a Trove loadout queued from another page', async () => {
    localStorage.removeItem('gearPlannerInfoDismissed')
    const items = [item('helm', gearPlannerSlots.head, 'Quiet Helm')]
    localStorage.setItem(
      pendingTroveEquippedKey,
      JSON.stringify([{ character: 'Robin', name: 'Quiet Helm', slots: ['Head'] }])
    )
    await renderReadyPage(dataWithItems(items))
    const picker = within(await screen.findByRole('dialog', { name: 'Create Equipped setups' }))
    expect(screen.queryByRole('dialog', { name: 'Gear Planner tutorial' })).toBeNull()
    expect(screen.queryByRole('tab', { name: /Equipped ·/ })).toBeNull()
    fireEvent.click(picker.getByRole('checkbox', { name: 'Robin' }))
    fireEvent.click(picker.getByRole('button', { name: 'Create 1 setup' }))
    expect(await screen.findByRole('tab', { name: 'Equipped · Robin' })).toBeTruthy()
    await waitFor(() => {
      expect(localStorage.getItem(pendingTroveEquippedKey)).toBe('[]')
      expect(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY)).toContain('Equipped · Robin')
    })
  })

  it('restores both legacy owner formats and preserves older v2 name-only imports', () => {
    localStorage.setItem(
      'troveData',
      JSON.stringify({
        Ring: { byCharacter: { Robin: { Inventory: 1, Bank: 0 } } },
        Helm: { byCharacter: [{ character: '-', locations: { SharedBank: 1, SharedCrafting: 2 } }] }
      })
    )
    expect([...readTroveInventory()]).toEqual([
      ['ring', ['Robin (Inventory)']],
      ['helm', ['Shared Bank', 'Shared Crafting Bank']]
    ])
    localStorage.setItem(troveStorageKey, JSON.stringify([' Ring ', 'Unknown']))
    expect([...readTroveInventory()]).toEqual([
      ['ring', ['Robin (Inventory)']],
      ['unknown', []]
    ])
  })

  it('shows a first-visit tutorial, remembers it, and lets users replay it from the guide', async () => {
    localStorage.removeItem('gearPlannerInfoDismissed')
    await renderReadyPage(data)
    const tutorial = within(screen.getByRole('dialog', { name: 'Gear Planner tutorial' }))
    expect(tutorial.getByRole('heading', { name: 'Set up your character' })).toBeTruthy()
    expect(tutorial.getByText('Step 1 of 4')).toBeTruthy()
    fireEvent.click(tutorial.getByRole('button', { name: 'Next' }))
    expect(tutorial.getByRole('heading', { name: 'Equip gear' })).toBeTruthy()
    fireEvent.click(tutorial.getByRole('button', { name: 'Back' }))
    expect(tutorial.getByText('Step 1 of 4')).toBeTruthy()
    for (const title of ['Equip gear', 'Check your bonuses', 'Save and share your setup']) {
      fireEvent.click(tutorial.getByRole('button', { name: 'Next' }))
      expect(tutorial.getByRole('heading', { name: title })).toBeTruthy()
    }
    fireEvent.click(tutorial.getByRole('button', { name: 'Start planning' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem('yourddo:gear-planner:tutorial-seen')).toBe('true')
    cleanup()
    await renderReadyPage(data)
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    const guide = within(screen.getByRole('dialog', { name: 'Gear Planner help' }))
    expect(guide.getByRole('heading', { name: 'Replace a ring using your Trove inventory' })).toBeTruthy()
    expect(guide.getByText('Download JSON')).toBeTruthy()
    expect(guide.getByText('Review backup')).toBeTruthy()
    fireEvent.click(guide.getByRole('button', { name: 'Start tutorial' }))
    const replay = within(screen.getByRole('dialog', { name: 'Gear Planner tutorial' }))
    expect(replay.getByText('Step 1 of 4')).toBeTruthy()
    fireEvent.click(replay.getByRole('button', { name: 'Skip tutorial' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves the planner ready for returning users with saved setups', async () => {
    localStorage.removeItem('gearPlannerInfoDismissed')
    const setup = createGearPlannerSetup('returning', 'Saved setup')
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )

    await renderReadyPage(data)

    expect(screen.getByRole('tab', { name: 'Saved setup' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Gear Planner tutorial' })).toBeNull()
  })

  it('opens a shared setup directly and keeps the guide available on demand', async () => {
    localStorage.removeItem('gearPlannerInfoDismissed')
    const previous = window.location.href
    try {
      const link = gearPlannerPermalink(createGearPlannerSetup('link', 'Shared loadout'), previous)
      window.history.replaceState(null, '', link)
      await renderReadyPage(data)
      expect(await screen.findByRole('tab', { name: 'Shared loadout' })).toBeTruthy()
      expect(screen.queryByRole('dialog')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Help' }))
      expect(screen.getByRole('dialog', { name: 'Gear Planner help' })).toBeTruthy()
    } finally {
      window.history.replaceState(null, '', previous)
    }
  })

  it('requires a local character choice before replacing a shared snapshot with a colliding library ID', async () => {
    const build = newBuild()
    build.name = 'Local Wizard'
    build.levels[0].classId = 1879048206
    localStorage.setItem('yourddo:character-builder:v1', JSON.stringify({
      active: 1, nextId: 2, characters: [{ id: 1, build }]
    }))
    const setup = createGearPlannerSetup('link', 'Shared loadout')
    setup.importedCharacter = {
      sourceId: 1, name: 'Shared Fighter', classes: 'Fighter 1', level: 1, skipped: 0, modifiers: [], abilityModifiers: []
    }
    const url = window.location.href
    try {
      window.history.replaceState(null, '', gearPlannerPermalink(setup, url))
      await renderReadyPage(data)
      await screen.findByRole('tab', { name: 'Shared loadout' })
      fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
      fireEvent.click(screen.getByRole('button', { name: 'Refresh or change build' }))
      const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Saved character' })
      const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Import character' })
      expect(select.selectedOptions[0].text).toBe('Choose a saved character')
      expect(submit.disabled).toBe(true)
      fireEvent.change(select, { target: { value: '1' } })
      expect(select.selectedOptions[0].text).toContain('Local Wizard')
      expect(submit.disabled).toBe(false)
      expect(screen.queryByRole('button', { name: 'Refresh snapshot' })).toBeNull()
    } finally {
      window.history.replaceState(null, '', url)
    }
  })

  it('requires a new character choice after library recovery reuses the snapshot ID', async () => {
    const build = newBuild()
    build.levels[0].classId = 1879048302
    localStorage.setItem('yourddo:character-builder:v1', JSON.stringify({
      generation: 'recovered', active: 2, nextId: 3, characters: [{ id: 2, build }]
    }))
    const state = createDefaultGearPlannerState()
    state.setups[0].importedCharacter = {
      sourceId: 2, name: 'Earlier Wizard', classes: 'Wizard 1', level: 1, skipped: 0, modifiers: [], abilityModifiers: []
    }
    localStorage.setItem(GEAR_PLANNER_STORAGE_KEY, JSON.stringify(createGearPlannerExport(state)))
    await renderReadyPage(data)
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh or change build' }))
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Saved character' })
    expect(select.value).toBe('0')
    fireEvent.change(select, { target: { value: '2' } })
    expect(screen.getByRole('button', { name: 'Import character' })).toBeTruthy()
  })

  it('opens the Trove import guide and copies the path for the selected format', async () => {
    const user = userEvent.setup()
    localStorage.setItem(troveStorageKey, JSON.stringify(['ring', 'boots']))
    await renderReadyPage(data)
    const trigger = screen.getByRole('button', { name: 'Import Trove' })
    expect(trigger.getAttribute('aria-description')).toBe('2 distinct items loaded')
    expect(trigger.parentElement).toBe(screen.getByRole('button', { name: 'Find gear' }).parentElement)
    fireEvent.click(trigger)
    const dialog = within(await screen.findByRole('dialog', { name: 'DH Trove Import' }))
    expect(dialog.getByRole('button', { name: 'Choose server folder' })).toBeTruthy()
    expect(dialog.getByRole('button', { name: 'Select JSON files' })).toBeTruthy()
    expect(document.querySelector('input[webkitdirectory]')).toBeTruthy()
    const copyShadowdale = dialog.getByRole('button', { name: 'Copy Shadowdale path' })
    const version5Path = '%LOCALAPPDATA%\\DungeonHelperData\\plugins\\Trove\\Shadowdale'
    expect(dialog.getByText(version5Path)).toBeTruthy()
    await user.click(copyShadowdale)
    expect(await navigator.clipboard.readText()).toBe(version5Path)

    fireEvent.click(dialog.getByLabelText('Legacy CSV'))
    const legacyPath = '%APPDATA%\\Dungeon Helper\\plugins\\Trove\\Shadowdale'
    expect(dialog.getByText(legacyPath)).toBeTruthy()
    await user.click(copyShadowdale)
    expect(await navigator.clipboard.readText()).toBe(legacyPath)
    expect(document.querySelector('input[webkitdirectory]')).toBeNull()
    expect(dialog.getByText('TroveExport.Inventory.csv')).toBeTruthy()
    expect(dialog.getAllByRole('button', { name: /^Copy .+ path$/ })).toHaveLength(4)
    expect(dialog.getByRole('button', { name: 'Upload DH Trove CSV' })).toBeTruthy()
  })

  it.each([0, 1, 4, 5, 8])(
    'shows all %i item enchantments in one bulleted list when a slot has effects',
    async (count) => {
      const enchantments = Array.from({ length: count }, (_, index) => ({ name: `Effect ${String(index + 1)}` }))
      await renderReadyPage(
        dataWithItems([item('enchanted-head', gearPlannerSlots.head, 'Enchanted Helm', 10, enchantments)])
      )

      fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Equip Enchanted Helm' }))

      const card = screen.getByTestId('gear-item-editor')
      if (count === 0) {
        expect(within(card).queryByRole('list', { name: 'Head enchantments' })).toBeNull()
        return
      }
      const list = within(card).getByRole('list', { name: 'Head enchantments' })
      expect(list.tagName).toBe('UL')
      expect(
        within(list)
          .getAllByRole('listitem')
          .map((entry) => entry.textContent)
      ).toEqual(enchantments.map(({ name }) => name))
      expect(within(card).queryByRole('region', { name: 'Head enchantments' })).toBeNull()
    }
  )

  it('lists all character slots in the equipment navigator', async () => {
    await renderReadyPage(data)

    expect(screen.getAllByTestId(/gear-slot-/).map((slot) => slot.getAttribute('data-testid'))).toEqual([
      'gear-slot-Eyes',
      'gear-slot-Head',
      'gear-slot-Neck',
      'gear-slot-Trinket',
      'gear-slot-Armor',
      'gear-slot-Cloak',
      'gear-slot-Wrists',
      'gear-slot-Waist',
      'gear-slot-First Finger',
      'gear-slot-Feet',
      'gear-slot-Hands',
      'gear-slot-Second Finger',
      'gear-slot-Main Hand',
      'gear-slot-Off Hand',
      'gear-slot-Quiver'
    ])
    expect(screen.getByText('0 / 15 equipped')).toBeTruthy()
  })

  it('renders an all-or-error load state and retries failed data loading', async () => {
    vi.mocked(loadGearPlannerData).mockRejectedValueOnce(new Error('ring.json unavailable')).mockResolvedValueOnce(data)

    render(
      <MantineProvider env='test'>
        <TroveProvider>
          <GearPlannerPage />
        </TroveProvider>
      </MantineProvider>
    )

    expect(screen.getByRole('status')).toBeTruthy()
    expect(await screen.findByText('Gear Planner data could not be loaded. Try again.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Gear Planner workspace' })).toBeTruthy()
    })
    expect(loadGearPlannerData).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['Spell Crit Damage', 'Fire', 'Spell Critical Damage: Fire'],
    ['Spell Crit Chance', 'Cold', 'Spell Critical Chance: Cold'],
    ['Spell Power', 'Light', 'Spell Power: Light'],
    ['Spell DCs', 'Illusion', 'Spell DC: Illusion']
  ])('selects an upgrade objective through %s, subtype, and bonus type', async (family, subtype, objective) => {
    const names = [
      'Spell Critical Damage: Fire',
      'Spell Critical Damage: Acid',
      'Cold Spell Critical Chance',
      'Spell Critical Chance: Acid',
      'Light Spell Power',
      'Spell Power: Fire',
      'sonic Spell Power',
      'Spell Power:',
      'Spell DC: Illusion',
      'Spell DC: Evocation'
    ]
    const helm = item(
      'caster',
      'Head',
      'Caster Helm',
      10,
      names.map((name) => ({ name, modifier: 3, bonus: 'Insight' }))
    )
    const alias = item('other', 'Neck', 'Other Helm', 10, [
      { name: 'Spell Power: Light', modifier: 2, bonus: 'Quality' },
      { name: 'Spell Critical Chance: Cold', modifier: 2, bonus: 'Quality' }
    ])
    await renderReadyPage(dataWithItems([helm, alias]))
    const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
    await click('Upgrade paths')
    await click('Choose a stat')
    await click(/^Spellcasting/)
    expect(screen.queryByRole('button', { name: objective })).toBeNull()
    await click(family)
    const dialog = within(screen.getByRole('dialog', { name: family }))
    const otherType = family === 'Spell Power' ? 'Fire' : family === 'Spell DCs' ? 'Evocation' : 'Acid'
    expect(dialog.getByRole('button', { name: otherType })).toBeTruthy()
    if (family === 'Spell Power') {
      expect(dialog.getByRole('button', { name: 'Sonic' })).toBeTruthy()
      expect(dialog.getByRole('button', { name: 'General' })).toBeTruthy()
    }
    await click(subtype)
    if (family === 'Spell Crit Chance' || family === 'Spell Power') {
      expect(screen.getByRole('button', { name: 'Quality' })).toBeTruthy()
    }
    await click('Back to ' + family)
    await click('Back to Spellcasting')
    await click(family)
    await click(subtype)
    await click('Insight')
    expect(await screen.findByRole('button', { name: objective + ' · Insight' })).toBeTruthy()
  })

  it('selects a skill by its short label and finds gear using the catalog effect', async () => {
    await renderReadyPage(
      dataWithItems([
        item('boots', 'Feet', 'Acrobat Boots', 10, [{ name: 'Skill: Balance', bonus: 'Insight', modifier: 3 }])
      ])
    )
    const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
    await click('Upgrade paths')
    await click('Choose a stat')
    await click(/^Skills/)
    await click('Balance')
    await click('Insight')
    expect(screen.getByRole('button', { name: 'Balance · Insight' })).toBeTruthy()
    await click('Find paths')
    expect(await screen.findByRole('button', { name: 'Preview' })).toBeTruthy()
  })

  it('finds set activations, ranks retained tiers, and can exclude raid gear', async () => {
    const baseline = item('old', 'Head', 'Current helm', 10, [], ['Current set'])
    const swap = item('swap', 'Head', 'Trade-off helm', 10, [], ['Quest set'])
    const boots = item('boots', 'Feet', 'Quest boots', 10, [], ['Quest set'])
    const raid = item('raid', 'Neck', 'Raid pendant', 10, [], ['Quest set', 'Raid set'])
    raid.source.isRaidItem = true
    const plain = item('plain', 'Hands', 'Stat gloves', 10, [{ name: 'Strength', modifier: 5, bonus: 'Insight' }])
    const setup = createGearPlannerSetup('active', 'Current gear')
    setup.equipment.Head = baseline
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )
    await renderReadyPage({
      ...dataWithItems([baseline, swap, boots, raid, plain]),
      standardSets: new Map(
        ['Current set', 'Quest set', 'Raid set'].map((name) => [name, { name, thresholds: [{ threshold: 1, effects: [] }] }])
      )
    })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Upgrade paths' }))
    await user.click(screen.getByRole('radio', { name: 'Set bonuses' }))
    await user.click(screen.getByRole('button', { name: 'Find paths' }))
    expect(await screen.findByText('3 paths')).toBeTruthy()
    expect(screen.getAllByRole('article').map((path) => path.querySelector('p')?.textContent)).toEqual([
      'Raid pendant', 'Quest boots', 'Trade-off helm'
    ])
    expect(screen.getByText('Quest set · 1-piece · Raid set · 1-piece')).toBeTruthy()

    await user.click(screen.getAllByRole('button', { name: 'Upgrade paths' })[0])
    await user.click(screen.getByRole('checkbox', { name: 'Exclude raid gear' }))
    await user.click(screen.getByRole('button', { name: 'Find paths' }))
    expect(await screen.findByText('2 paths')).toBeTruthy()
    expect(screen.queryByText('Raid pendant')).toBeNull()
  })

  it('previews a suggested upgrade and saves it separately from its baseline', async () => {
    const helm = item('helpful', 'Head', 'Insight Helm', 10, [{ name: 'Strength +3', modifier: 3, bonus: 'Insight' }])
    await renderReadyPage(dataWithItems([helm]))
    const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
    await click('Upgrade paths')
    const user = userEvent.setup()
    await click('Choose a stat')
    await user.type(screen.getByRole('textbox', { name: 'Search stats' }), 'Stren')
    expect(screen.queryByRole('button', { name: 'Strength +3' })).toBeNull()
    await click('Strength')
    await click('Insight')
    await click('Find paths')
    await click('Preview')
    const dialog = within(await screen.findByRole('dialog', { name: 'Compare loadouts' }))
    expect(dialog.getByRole('row', { name: /Strength/ }).textContent).toContain('+3')
    fireEvent.keyDown(dialog.getByRole('table'), { key: 'Escape', code: 'Escape' })
    await click('Save as setup')
    expect(await screen.findByText('Upgrade path saved as a new setup.')).toBeTruthy()
    await waitFor(() => {
      const saved = parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? '{}'))
      expect(saved.setups).toHaveLength(2)
      expect(JSON.stringify(saved.setups[0])).not.toContain('helpful')
      expect(JSON.stringify(saved.setups[1])).toContain('helpful')
    })
  })

  it('applies an upgrade path to the active setup and undoes it as one edit', async () => {
    const setup = createGearPlannerSetup('active', 'Current gear')
    setup.character.focusStats = ['Wisdom']
    const spare = createGearPlannerSetup('spare', 'Spare gear')
    const effectsAdded = [{ name: 'Wisdom', modifier: 4, bonus: 'Insight' }]
    const source = { name: 'Sapphire of Wisdom', augmentType: 'Blue', minLevel: 10, effectsAdded }
    const augment = { ...source, source }
    const helm = item('helm', 'Head', 'Socket Helm', 10, [], [], [{ augmentType: 'Blue' }])
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [spare, setup], activeSetupId: setup.id }))
    )
    await renderReadyPage(dataWithItems([helm], [augment]))

    fireEvent.click(screen.getByRole('button', { name: 'Upgrade paths' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find paths' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to current setup' }))
    expect(await screen.findByText('Upgrade path applied to the current setup.')).toBeTruthy()
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Socket Helm')
    const saved = () =>
      parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? '{}'))
    await waitFor(() => {
      expect(saved()).toMatchObject({
        activeSetupId: setup.id,
        setups: [
          { id: spare.id, name: spare.name, equipment: { Head: null }, selectedAugments: [] },
          { id: setup.id, name: setup.name, equipment: { Head: helm.id } }
        ]
      })
      expect(saved().setups[1].selectedAugments).toEqual([
        { itemId: helm.id, slotIndex: 0, augmentId: gearPlannerAugmentIdentity(augment) }
      ])
    })
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')
    await waitFor(() => {
      expect(saved().setups[1]).toMatchObject({ equipment: { Head: null }, selectedAugments: [] })
    })
  })

  it('regears several slots within the target level while retaining current enchantments', () => {
    const stat = (name: string, modifier: number) => ({ name, modifier, bonus: 'Enhancement' })
    const sockets = [{ augmentType: 'Blue' }]
    const helm = item('old', 'Head', 'Old helm', 5, [stat('Strength', 2)], ['Echo'], sockets)
    const pendant = item('old-neck', 'Neck', 'Old pendant', 5, [stat('Dexterity', 2)], ['Echo'])
    const balanced = item('balanced', 'Head', 'Balanced helm', 12, [stat('Strength', 3), stat('Wisdom', 3)], [], sockets)
    const necklace = item('neck', 'Neck', 'New pendant', 12, [stat('Dexterity', 4)], ['Echo'])
    necklace.source.isRaidItem = true
    const tooHigh = item('high', 'Head', 'Over-level helm', 13, [stat('Strength', 10), stat('Wisdom', 10)])
    const absoluteLevel = { ...tooHigh, id: 'absolute', minimumLevel: 12, absoluteMinimumLevel: 13 }
    const losesStrength = item('trade', 'Head', 'Trade-off helm', 12, [stat('Wisdom', 3)])
    const augment = (name: string, modifier: number): GearPlannerAugment => ({
      name, augmentType: 'Blue', minLevel: 5,
      effectsAdded: [{ name: 'Wisdom', modifier, bonus: 'Insight' }], source: {}
    })
    const owned = augment('Owned sapphire', 2)
    const unowned = augment('Unowned sapphire', 5)
    const catalog = {
      ...dataWithItems([helm, pendant, balanced, necklace, tooHigh, absoluteLevel, losesStrength], [owned, unowned]),
      standardSets: new Map([['Echo', { name: 'Echo', thresholds: [{ threshold: 2, effects: [] }] }]])
    }
    const setup = createGearPlannerSetup('a', 'Regear')
    setup.character.focusStats = ['Wisdom']
    setup.importedCharacter = {
      name: 'Hero', classes: 'Fighter 5', level: 5, skipped: 0, abilityModifiers: [],
      modifiers: [{ stat: 'Intelligence', source: 'Character', value: 10 }]
    }
    setup.equipment.Head = helm
    setup.equipment.Neck = pendant
    const stock = new TroveSnapshot()
    stock.isV5 = true
    stock.record(owned.name, 'Shared Bank', '', 1, 'BtA')
    const base: RegearRequest = { kind: 'Regear', level: 12, augmentMode: 'none' }
    function run(request: RegearRequest) {
      const search = searchRegear(setup, 'Character', catalog, essenceData, request, stock)
      let step = search.next()
      while (!step.done) step = search.next()
      return step.value
    }

    expect(run(base)).toMatchObject({
      retained: 2, tracked: 2, changed: ['Head', 'Neck'], focus: [{ name: 'Wisdom', delta: 3 }],
      setup: { equipment: { Head: balanced, Neck: necklace }, slottedAugments: {} }
    })
    expect(run({ ...base, augmentMode: 'all' })?.setup.slottedAugments[balanced.id]?.[0]).toBe(unowned)
    expect(run({ ...base, augmentMode: 'owned' })?.setup.slottedAugments[balanced.id]?.[0]).toBe(owned)
    expect(run({ ...base, excludeRaidGear: true })?.setup.equipment.Neck).toBe(pendant)
    const preserve = { name: 'Echo', id: 'item:Echo:0', label: 'Echo · 2-piece' }
    expect(run({ ...base, preserve })?.setup.equipment).toMatchObject({ Head: helm, Neck: necklace })
    expect(run({ ...base, level: 4, preserve })).toBeNull()
    expect(setup.equipment.Head).toBe(helm)
    expect(setup.slottedAugments).toEqual({})
  })

  it('prefers a native gear upgrade over a higher substitute augment for the same bonus', () => {
    const charisma = (modifier: number) => ({ name: 'Charisma', modifier, bonus: 'Enhancement' })
    const gem = (name: string, modifier: number): GearPlannerAugment => ({
      name, augmentType: 'Blue', minLevel: 5, effectsAdded: [charisma(modifier)], source: {}
    })
    const socket = [{ augmentType: 'Blue' }]
    const ring = item('old-ring', 'First Finger', 'Current ring', 5, [], [], socket)
    const nextRing = item('new-ring', 'First Finger', 'New socket ring', 10, [], [], socket)
    const necklace = item('necklace', 'Neck', 'Charisma necklace', 10, [charisma(6)])
    const oldGem = gem('Old Charisma gem', 3)
    const newGem = gem('New Charisma gem', 7)
    const setup = createGearPlannerSetup('a', 'Charisma')
    setup.character.focusStats = ['Charisma']
    setup.equipment['First Finger'] = ring
    setup.slottedAugments = { [ring.id]: { 0: oldGem } }
    function propose(items: GearPlannerItem[]) {
      const search = searchRegear(
        setup, 'Character', dataWithItems(items, [oldGem, newGem]), essenceData,
        { kind: 'Regear', level: 10, augmentMode: 'all' }, new Map()
      )
      let step = search.next()
      while (!step.done) step = search.next()
      return step.value
    }
    expect(propose([ring, nextRing])?.setup.slottedAugments[nextRing.id]?.[0]).toBe(newGem)
    expect(propose([ring, nextRing, necklace])).toMatchObject({
      focus: [{ name: 'Charisma', delta: 3 }],
      setup: { equipment: { 'First Finger': ring, Neck: necklace }, slottedAugments: { [ring.id]: { 0: oldGem } } }
    })
  })

  it('upgrades level 10 gear toward level 30 even when the old item has a unique enchantment', () => {
    const strength = (modifier: number, bonus = 'Enhancement') => ({ name: 'Strength', modifier, bonus })
    const old = item('heroic', 'Head', 'Heroic helm', 10, [strength(4), { name: 'Underwater Action' }], [], [
      { augmentType: 'Blue' }
    ])
    const epic = item('epic', 'Head', 'Epic helm', 30, [
      strength(14), { name: 'Constitution', modifier: 10, bonus: 'Enhancement' }
    ])
    const overLevel = item('over-level', 'Head', 'Over-level helm', 31, [strength(30)])
    const augment: GearPlannerAugment = {
      name: 'Insightful Strength', augmentType: 'Blue', minLevel: 10, effectsAdded: [strength(2, 'Insight')], source: {}
    }
    const setup = createGearPlannerSetup('a', 'Heroic gear')
    setup.maximumLevel = 10
    setup.equipment.Head = old
    const catalog = dataWithItems([old, epic, overLevel], [augment])
    for (const augmentMode of ['all', 'none'] as const) {
      const search = searchRegear(setup, 'Character', catalog, essenceData, { kind: 'Regear', level: 30, augmentMode }, new Map())
      let step = search.next()
      while (!step.done) step = search.next()
      expect(step.value).toMatchObject({ tracked: 2, retained: 1, setup: { equipment: { Head: epic } } })
    }
    const sidegrade = item('sidegrade', 'Head', 'Higher-level sidegrade', 30, [strength(4)])
    const search = searchRegear(
      setup, 'Character', dataWithItems([old, sidegrade]), essenceData,
      { kind: 'Regear', level: 30, augmentMode: 'none' }, new Map()
    )
    let step = search.next()
    while (!step.done) step = search.next()
    expect(step.value?.changed).toEqual([])
  })

  it('honors Focus Stat order over enchantment retention when regearing', () => {
    const stat = (name: string, modifier: number) => ({ name, modifier, bonus: 'Enhancement' })
    const old = item('heroic', 'Head', 'Heroic helm', 10, [stat('Strength', 4), { name: 'Underwater Action' }])
    const strong = item('strength', 'Head', 'Strength helm', 30, [
      stat('Strength', 15), stat('Wisdom', 2), { name: 'Underwater Action' }
    ])
    const wise = item('wisdom', 'Head', 'Wisdom helm', 30, [stat('Strength', 5), stat('Wisdom', 9)])
    const setup = createGearPlannerSetup('a', 'Heroic gear')
    setup.equipment.Head = old
    const catalog = dataWithItems([old, strong, wise])
    for (const [focuses, expected] of [
      [['Wisdom', 'Strength'], wise],
      [['Strength', 'Wisdom'], strong]
    ] as const) {
      setup.character.focusStats = [...focuses]
      const search = searchRegear(
        setup, 'Character', catalog, essenceData, { kind: 'Regear', level: 30, augmentMode: 'none' }, new Map()
      )
      let step = search.next()
      while (!step.done) step = search.next()
      expect(step.value?.setup.equipment.Head).toBe(expected)
    }
  })

  it.each(['augmented', 'native', 'absent'])(
    'prefers native upgrades in all gear searches when the prior bonus is %s',
    (prior) => {
      const charisma = (modifier: number) => ({ name: 'Charisma', modifier, bonus: 'Enhancement' })
      const sockets = [{ augmentType: 'Blue' }]
      const helm = item('old', 'Head', 'Current helm', 5, prior === 'native' ? [charisma(3)] : [], [], sockets)
      const native = item('native', 'Head', 'Charisma helm', 10, [charisma(6)], [], sockets)
      const shell = item('shell', 'Head', 'Unenchanted helm', 10, [], [], sockets)
      const oldGem: GearPlannerAugment = {
        name: 'Old sapphire', augmentType: 'Blue', minLevel: 1, effectsAdded: [charisma(3)], source: {}
      }
      const newGem: GearPlannerAugment = {
        name: 'New sapphire', augmentType: 'Blue', minLevel: 1, effectsAdded: [charisma(7)], source: {}
      }
      const setup = createGearPlannerSetup('a', 'Caster')
      const catalog = dataWithItems([helm, native, shell], [oldGem, newGem])
      setup.equipment.Head = helm
      if (prior === 'augmented') setup.slottedAugments = { [helm.id]: { 0: oldGem } }
      setup.character.focusStats = ['Charisma']
      const existing = prior === 'absent' ? 0 : 3

      const request: PathRequest = { kind: 'Stat', objective: 'Charisma', locked: [], protectedTiers: [], character: '' }
      const search = searchUpgradePaths(setup, 'Character', catalog, essenceData, request, new Map())
      let step = search.next()
      while (!step.done) step = search.next()
      expect(step.value[0]).toMatchObject({ name: native.source.name, gain: 6 - existing, augments: [] })
      expect(step.value).toContainEqual(expect.objectContaining({ name: shell.source.name, gain: 7 - existing }))

      const replacements = [...findSlotReplacements(setup, 'Head', catalog, essenceData, 'Charisma')]
        .filter((row) => row !== undefined)
      expect(shortlistReplacements(replacements, 'Charisma')).toMatchObject([
        { item: native, augments: [] },
        { item: shell, augments: [{ augment: newGem }] }
      ])

      const effects = collectRecommendationEffects(setup, essenceData, catalog.reforging)
      const recommend = createAugmentRecommender(setup, catalog, catalog.augments, ['Charisma'], effects)
      const ranker = createBrowserFocusRanker(['Charisma'], recommend, setup, effects)
      expect(ranker.rank(prepareGearPlannerCandidates([shell, native]), true)).toMatchObject([
        { candidate: { item: native }, augments: [] },
        { candidate: { item: shell }, augments: [{ augment: newGem }] }
      ])
      const insight = {
        ...newGem, name: 'Insightful sapphire',
        effectsAdded: [{ name: 'Charisma', modifier: 1, bonus: 'Insight' }]
      }
      const recommendSupplement = createAugmentRecommender(
        setup, catalog, [newGem, insight], ['Charisma'], effects
      )
      expect(recommendSupplement(native)).toMatchObject([{ augment: insight }])
    }
  )

  it.each(['Apply to current setup', 'Save as new setup'])('inspects and accepts a Regear loadout with %s', async (action) => {
    const wisdom = (modifier: number) => ({ name: 'Wisdom', modifier, bonus: 'Enhancement' })
    const old = item('old', 'Head', 'Old helm', 5, [wisdom(2)])
    const upgrade = item('new', 'Head', 'New helm', 10, [wisdom(4)], [], [{ augmentType: 'Blue' }])
    const effectsAdded = [{ name: 'Wisdom', modifier: 1, bonus: 'Insight' }]
    const source = { name: 'Wisdom sapphire', augmentType: 'Blue', minLevel: 10, effectsAdded }
    const augment = { ...source, source }
    const setup = createGearPlannerSetup('a', 'Current gear')
    setup.equipment.Head = old
    setup.maximumLevel = 15
    setup.character.focusStats = ['Wisdom']
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )
    await renderReadyPage(dataWithItems([old, upgrade, item('high', 'Head', 'High helm', 11, [wisdom(9)])], [augment]))

    fireEvent.click(screen.getByRole('button', { name: 'Upgrade paths' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Regear' }))
    fireEvent.change(screen.getByLabelText('Target level'), { target: { value: '10' } })
    expect(screen.queryByRole('button', { name: 'Preview loadout' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Find regear' }))
    const proposed = await screen.findByRole('region', { name: 'Proposed loadout' })
    expect(proposed.getAttribute('data-view')).toBe('list')
    const helm = () => within(proposed).getByRole('button', { name: /Head.*New helm/ })
    fireEvent.click(helm())
    expect(await within(proposed).findByText(/Wisdom sapphire/)).toBeTruthy()
    expect(await within(proposed).findByRole('group', { name: 'New helm enchantments' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Grid' }))
    expect(proposed.getAttribute('data-view')).toBe('grid')
    expect(helm().getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Preview loadout' }))
    const comparison = within(await screen.findByRole('dialog', { name: 'Compare loadouts' }))
    expect(comparison.getByRole('row', { name: /Wisdom/ }).textContent).toContain('+3')
    expect((await screen.findByRole('dialog', { name: 'Compare loadouts' })).textContent).toContain('Current gear')
    fireEvent.keyDown(comparison.getByRole('table'), { key: 'Escape', code: 'Escape' })
    const saved = () => parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? '{}'))
    expect(saved().setups[0].equipment.Head).toBe(old.id)
    fireEvent.click(screen.getByRole('button', { name: action }))
    await waitFor(() => {
      const state = saved()
      const active = state.setups.find(({ id }) => id === state.activeSetupId)
      expect(active).toMatchObject({
        equipment: { Head: upgrade.id },
        selectedAugments: [{ itemId: upgrade.id, slotIndex: 0, augmentId: gearPlannerAugmentIdentity(augment) }]
      })
      if (action === 'Apply to current setup') {
        expect(state.setups).toHaveLength(1)
        expect(active).toMatchObject({ id: setup.id, maximumLevel: 15 })
      } else {
        expect(state.setups).toHaveLength(2)
        expect(state.setups[0].equipment.Head).toBe(old.id)
        expect(active).toMatchObject({ name: 'Current gear · Level 10', maximumLevel: 10 })
      }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    await waitFor(() => {
      expect(saved().setups).toMatchObject([{ id: setup.id, equipment: { Head: old.id } }])
    })
  })

  it('uses ordered focus stats for slot replacements and paths while preserving explicit objectives', () => {
    const stat = (name: string, modifier: number) => ({ name, modifier, bonus: 'Enhancement' })
    const candidates = [
      item('dc', 'Head', 'DC helm', 10, [stat('Wisdom', 2)]),
      item('hp', 'Head', 'HP helm', 10, [stat('Maximum Hit Points', 20)]),
      item('both', 'Head', 'Both', 10, [stat('Wisdom', 1), stat('Maximum Hit Points', 1)]),
      item('lower', 'Head', 'Lesser DC helm', 10, [stat('Wisdom', 1)])
    ]
    const catalog = dataWithItems(candidates)
    const setup = createGearPlannerSetup('a', 'Focus')
    setup.character.focusStats = ['Wisdom', 'Maximum Hit Points']
    const slots = () =>
      shortlistReplacements(
        [...findSlotReplacements(setup, 'Head', catalog, essenceData)].filter((row) => row !== undefined),
        null
      ).map((row) => row.item.source.name)
    const paths = (kind: PathRequest['kind']) => {
      const search = searchUpgradePaths(
        setup,
        'Character',
        catalog,
        essenceData,
        { kind, objective: 'Maximum Hit Points', character: '', locked: [], protectedTiers: [] },
        new Map()
      )
      let step = search.next()
      while (!step.done) step = search.next()
      return step.value.map((row) => row.name)
    }
    expect(slots()).toEqual(['DC helm', 'Both', 'Lesser DC helm', 'HP helm'])
    expect(paths('Focus stats')).toEqual(slots())
    expect(paths('Stat')).toEqual(['HP helm', 'Both'])
    setup.character.focusStats.reverse()
    expect(slots()).toEqual(['HP helm', 'Both', 'DC helm', 'Lesser DC helm'])
    expect(paths('Focus stats')).toEqual(slots())
  })

  it('keeps qualified published spell power separate when calculating stat objectives', () => {
    const spellPower = 'Spell Power: Universal'
    const inspire = 'Inspire Courage: Spell Power: Universal'
    const helm = item('inspire', 'Head', 'Bardic helm', 10, [
      { name: spellPower, modifier: 3, bonus: 'Enhancement' },
      { name: inspire, modifier: 2, bonus: 'Enhancement' }
    ])
    const catalog = { ...dataWithItems([helm]), enchantmentNames: [spellPower, inspire] }
    const setup = createGearPlannerSetup('bard', 'Bard')
    setup.equipment.Head = helm
    const snapshot = loadoutSnapshot(setup, 'Character', catalog, essenceData, inspire)
    expect(snapshot.Stats.get(inspire)?.amount).toBe(2)
    expect(snapshot.Stats.get(spellPower)?.amount).toBe(3)
    expect(snapshot.objectiveBonuses.get('enhancement')?.amount).toBe(2)
  })

  it('offers compound names in exact gear search even when the published list only names stats', async () => {
    const compound = { name: 'Deception +2' }
    const catalog = dataWithItems([
      item('deception', 'Head', 'Sneaky Helm', 4, [
        { name: 'Sneak Attack Rolls', modifier: 2, compound },
        { name: 'Sneak Attack Damage', modifier: 3, compound }
      ])
    ])
    await renderReadyPage({ ...catalog, enchantmentNames: ['Sneak Attack Rolls', 'Sneak Attack Damage'] })
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    const search = screen.getByRole('combobox', { name: 'Search items' })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'deception' } })
    fireEvent.click(await screen.findByRole('option', { name: compound.name }))
    expect(screen.getByRole('button', { name: 'Equip Sneaky Helm' })).toBeTruthy()
  })

  it('uses exported enchantment labels in Focus Stats and exact equipment search', async () => {
    const dice = 'Eldritch Blast: Dice'
    const pact = 'Eldritch Blast: Pact Dice'
    const catalog = dataWithItems([
      item('dice', 'Head', 'Base Helm', 10, [{ name: dice, modifier: 2 }]),
      item('pact', 'Head', 'Pact Helm', 10, [{ name: pact, modifier: 3 }]),
      item('hidden-name', 'Head', 'Other Helm', 10, [{ name: 'Legacy private label', modifier: 1 }])
    ])
    await renderReadyPage({ ...catalog, enchantmentNames: [dice, pact, 'Skill: Jump'] })
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add focus stat' }))
    const stats = screen.getByRole('textbox', { name: 'Search stats' })
    fireEvent.change(stats, { target: { value: 'Legacy' } })
    expect(screen.getByText('No matching stats.')).toBeTruthy()
    fireEvent.change(stats, { target: { value: 'jump' } })
    expect(screen.getByRole('button', { name: 'Skill: Jump' })).toBeTruthy()
    fireEvent.change(stats, { target: { value: 'eldritch' } })
    expect(screen.getByRole('button', { name: dice })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: pact }))
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    const search = screen.getByRole('combobox', { name: 'Search items' })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'eldritch' } })
    fireEvent.click(await screen.findByRole('option', { name: pact }))
    expect(screen.getByRole('combobox', { name: 'Exact enchantment' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Equip Pact Helm' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Equip Base Helm' })).toBeNull()
  })

  it('selects a setup focus stat and uses it to find upgrade paths', async () => {
    const setup = createGearPlannerSetup('a', 'Focus')
    const priorities = [
      'Strength',
      'Dexterity',
      'Constitution',
      'Intelligence',
      'Wisdom',
      'Charisma',
      'Armor Class',
      'Fortification',
      'Maximum Hit Points'
    ]
    setup.character.focusStats = priorities
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )
    await renderReadyPage(
      dataWithItems([
        item('focushelm', 'Head', 'Focus helm', 10, [{ name: 'Jump', modifier: 2, bonus: 'Enhancement' }])
      ])
    )
    const user = userEvent.setup()
    const click = async (name: string) => {
      await user.click(await screen.findByRole('button', { name }))
    }
    await click('Character setup')
    await click('Add focus stat')
    await user.click(screen.getByRole('button', { name: /^Skills/ }))
    await click('Jump')
    expect(await screen.findByRole('button', { name: 'Remove Skill: Jump' })).toBeTruthy()
    const saved = parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? '{}'))
    expect(saved.setups[0].character?.focusStats).toEqual([...priorities, 'Skill: Jump'])
    expect(screen.queryByRole('button', { name: 'Add focus stat' })).toBeNull()
    await user.click(screen.getAllByRole('button', { name: 'Upgrade paths' })[0])
    await click('Find paths')
    expect(await screen.findByText('Skill: Jump +2')).toBeTruthy()
  })

  it('ranks the strongest focus values first in slot and all-slot browsing and can restore the catalog order', async () => {
    await renderReadyPage(
      dataWithItems([
        item('heavy', 'Head', 'Heavy Helm', 24, [{ name: 'Jump', modifier: -2 }]),
        item('dex', 'Head', 'Agile Helm', 20, [{ name: 'Dexterity', modifier: 4 }]),
        item('jump', 'Head', 'Leaping Helm', 10, [
          { name: 'Jump +4', modifier: 4, bonus: 'Competence' },
          { name: 'Jump', modifier: 2, bonus: 'Competence' },
          { name: 'Jump', modifier: 1, bonus: 'Insight' }
        ]),
        item('both', 'Head', 'Acrobat Helm', 8, [
          { name: 'Skill: Jump', modifier: 3 },
          { name: 'Dexterity', modifier: 2 }
        ])
      ])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add focus stat' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search stats' }), { target: { value: 'jump' } })
    fireEvent.click(screen.getByRole('button', { name: 'Jump' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add focus stat' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search stats' }), { target: { value: 'dexterity' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dexterity' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))

    const ranked = ['Leaping', 'Acrobat', 'Agile', 'Heavy']
    const resultOrder = () =>
      screen
        .getAllByRole('button', { name: /^Equip (?:Acrobat|Leaping|Agile|Heavy) Helm/ })
        .map((button) => button.getAttribute('aria-label')?.split(' ')[1])

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    expect(resultOrder()).toEqual(ranked)
    expect(screen.getByText('Focus match · #1 Skill: Jump +5')).toBeTruthy()
    expect(screen.getByText('Focus match · #1 Skill: Jump +3 · #2 Dexterity +2')).toBeTruthy()
    const searchOptions = within(screen.getByRole('group', { name: 'Item search options' }))
    expect(searchOptions.getByRole('checkbox', { name: 'Show conflicting or lesser items' })).toBeTruthy()
    fireEvent.click(searchOptions.getByRole('checkbox', { name: 'Focus stats first' }))
    expect(resultOrder()).toEqual(['Heavy', 'Agile', 'Leaping', 'Acrobat'])

    fireEvent.click(screen.getByRole('button', { name: 'Find gear' }))
    expect(resultOrder()).toEqual(ranked)
  })

  it('recommends a Constitution augment for the actual imported HP gain', async () => {
    const socket = item('socket', 'Head', 'Bulwark Helm', 8, [], [], [{ augmentType: 'Blue' }])
    const effectsAdded = [{ name: 'Constitution', bonus: 'Enhancement', modifier: 1 }]
    const source = { name: 'Diamond of Constitution +1', augmentType: 'Colorless', minLevel: 1, effectsAdded }
    const setup = createGearPlannerSetup('a', 'Fighter')
    setup.character.focusStats = ['Maximum Hit Points']
    setup.importedCharacter = {
      name: 'Fighter',
      classes: 'Fighter 8',
      sourceId: 1,
      skipped: 0,
      level: 8,
      modifiers: [
        { stat: 'Constitution', source: 'Base', value: 9 },
        { stat: 'Maximum Hit Points', source: 'Base HP', value: 119 }
      ],
      abilityModifiers: [{ stat: 'Maximum Hit Points', ability: 'Constitution', times: 8 }]
    }
    setup.equipment.Head = socket
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: 'a' }))
    )
    await renderReadyPage(dataWithItems([socket], [{ ...source, source }]))
    fireEvent.click(within(screen.getByTestId('augment-slot-socket-0')).getByRole('combobox'))
    expect(
      within(screen.getByRole('dialog', { name: 'Blue' })).getByText('+8 Maximum Hit Points for your loadout')
    ).toBeTruthy()
  })
  it('projects compatible augment gains in browse results and applies them only on request', async () => {
    const jump = (modifier: number, bonus: string) => ({ name: 'Skill: Jump', modifier, bonus })
    const augment = (
      name: string,
      augmentType: string,
      minLevel: number,
      modifier: number,
      bonus: string,
      stat = 'Skill: Jump'
    ): GearPlannerAugment => {
      const effectsAdded = [{ name: stat, modifier, bonus }]
      return { name, augmentType, minLevel, effectsAdded, source: { name, augmentType, minLevel, effectsAdded } }
    }
    const socket = item('socket', 'Head', 'Socket Helm', 10, [jump(1, 'Quality')], [], [{ augmentType: 'Blue' }])
    const plain = item('plain', 'Head', 'Plain Helm', 10, [jump(4, 'Quality')])
    const boots = item('boots', 'Feet', 'Jump Boots', 10, [jump(6, 'Competence')])
    const best = augment('Compatible Jump Augment', 'Blue', 10, 8, 'Insight')
    const strength = augment('Fallback Strength Augment', 'Blue', 8, 20, 'Enhancement', 'Strength')
    const catalog = dataWithItems(
      [socket, plain, boots],
      [
        augment('Wrong Color', 'Red', 10, 50, 'Insight'),
        augment('Too High', 'Blue', 12, 50, 'Insight'),
        augment('Covered Jump Augment', 'Blue', 10, 5, 'Competence'),
        strength,
        best
      ]
    )
    const setup = createGearPlannerSetup('a', 'Focus')
    setup.character.focusStats = [
      'Skill: Jump',
      'Dexterity',
      'Constitution',
      'Intelligence',
      'Wisdom',
      'Charisma',
      'Armor Class',
      'Fortification',
      'Maximum Hit Points',
      'Strength'
    ]
    setup.equipment.Feet = boots
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )
    await renderReadyPage(catalog)
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    const results = screen.getByTestId('gear-item-browser')
    expect(within(results).getAllByText('Suggested augments')).toHaveLength(1)
    expect(within(results).queryByText(/With suggested augments/i)).toBeNull()
    expect(within(results).getByText('Blue 1 · Compatible Jump Augment · +8 Skill: Jump')).toBeTruthy()
    expect(within(results).queryByText(/Wrong Color|Too High|Covered Jump Augment/)).toBeNull()
    expect(
      within(results)
        .getAllByRole('button', { name: /^Equip (?:Socket|Plain) Helm$/ })[0]
        .getAttribute('aria-label')
    ).toBe('Equip Socket Helm')

    const actions = within(results).getByRole('group', { name: 'Equip options for Socket Helm' })
    expect(actions.closest('li')?.children[1]).toBe(actions)
    expect(within(actions).getByRole('button', { name: 'Equip Socket Helm' })).toBeTruthy()
    fireEvent.click(within(actions).getByRole('button', { name: 'Equip with augments' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Socket Helm')
    expect(screen.getByTestId('augment-slot-socket-0').textContent).toContain(best.name)
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change item' }))
    const equippedResult = within(screen.getByRole('group', { name: 'Equip options for Socket Helm' }))
    expect(equippedResult.queryByText('Suggested augments')).toBeNull()
    expect(equippedResult.queryByRole('button', { name: 'Equip with augments' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(within(screen.getByTestId('gear-item-browser')).getByRole('button', { name: 'Equip Socket Helm' }))
    const slot = within(screen.getByTestId('augment-slot-socket-0'))
    fireEvent.click(slot.getByRole('combobox', { name: 'Blue' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Blue' }))
    expect(dialog.getByText('Recommended')).toBeTruthy()
    expect(dialog.getByText('+8 Skill: Jump for your loadout')).toBeTruthy()
    const search = dialog.getByRole('textbox', { name: 'Search augments' })
    fireEvent.change(search, { target: { value: 'Fallback' } })
    expect(dialog.getByText('+20 Strength for your loadout')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'Covered' } })
    expect(dialog.queryByText('Recommended')).toBeNull()
    expect(dialog.getByText('No Focus Stat gains among these results.')).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(dialog.getByRole('button', { name: /Recommended.*Compatible Jump Augment/ }))
    expect(slot.getByRole('combobox', { name: 'Blue' }).textContent).toBe(best.name)
    fireEvent.click(slot.getByRole('combobox', { name: 'Blue' }))
    expect(
      within(screen.getByRole('dialog', { name: 'Blue' })).getByText('No upgrade over the slotted augment for your Focus Stats.')
    ).toBeTruthy()
    expect(within(screen.getByRole('dialog', { name: 'Blue' })).queryByText('Recommended')).toBeNull()
  })

  it('includes suggested sockets in upgrade projections and Trove availability', () => {
    const effectsAdded = [{ name: 'Skill: Jump', modifier: 8, bonus: 'Insight' }]
    const augment: GearPlannerAugment = {
      name: 'Insightful Jump',
      augmentType: 'Blue',
      minLevel: 10,
      effectsAdded,
      source: { name: 'Insightful Jump', augmentType: 'Blue', minLevel: 10, effectsAdded }
    }
    const helm = item('head', 'Head', 'Socket Helm', 10, [], [], [{ augmentType: 'Blue' }])
    const catalog = dataWithItems([helm], [augment])
    const setup = createGearPlannerSetup('a', 'Focus')
    setup.character.focusStats = ['Skill: Jump']
    const rows = [...findSlotReplacements(setup, 'Head', catalog, essenceData)]
    expect(rows[0]).toMatchObject({ augments: [{ index: 0, augment }], focus: [{ name: 'Skill: Jump', delta: 8 }] })

    const paths = searchUpgradePaths(
      setup,
      'Character',
      catalog,
      essenceData,
      { kind: 'Stat', objective: 'Skill: Jump', locked: [], protectedTiers: [], character: 'Hero' },
      new Map([['socket helm', ['Hero (Inventory)']]])
    )
    let step = paths.next()
    while (!step.done) step = paths.next()
    expect(step.value).toMatchObject([
      { name: 'Socket Helm', delta: '+8', availability: 'Farm', augments: [{ index: 0, augment }] }
    ])
    expect(step.value[0]?.setup.slottedAugments[helm.id]?.[0]).toBe(augment)
    expect(setup.slottedAugments).toEqual({})
  })

  it('filters augments before ranking replacements and open socket paths', async () => {
    const wisdom = (modifier: number) => ({ name: 'Wisdom', modifier, bonus: 'Enhancement' })
    const sockets = [{ augmentType: 'Blue' }]
    const old = item('old', 'Head', 'Old helm', 10, [wisdom(2)], [], sockets)
    const upgrade = item('upgrade', 'Head', 'Upgrade helm', 10, [wisdom(3)], [], sockets)
    const gem = (name: string, modifier: number): GearPlannerAugment => {
      const source = {
        name, augmentType: 'Blue', minLevel: 10, effectsAdded: [{ ...wisdom(modifier), bonus: 'Insight' }]
      }
      return { ...source, source }
    }
    const owned = gem('Owned sapphire', 5)
    const missing = gem('Unowned sapphire', 8)
    const setup = createGearPlannerSetup('a', 'Focus')
    setup.equipment.Head = old
    setup.character.focusStats = ['Wisdom']
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
    )
    const stock = new TroveSnapshot()
    stock.isV5 = true
    stock.record(owned.name, 'Shared Bank', '', 1, 'BtA')
    localStorage.setItem(troveStorageKey, serializeTroveInventory(stock, '2026-12-12'))
    await renderReadyPage(dataWithItems([old, upgrade], [owned, missing]))

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Find upgrades' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Find upgrades · Head' }))
    const slotMode = dialog.getByRole('combobox', { name: 'Augments' })
    expect(await dialog.findByText(/Blue 1 · Unowned sapphire/)).toBeTruthy()
    await user.selectOptions(slotMode, 'Owned augments only')
    expect(await dialog.findByText(/Blue 1 · Owned sapphire/)).toBeTruthy()
    expect(dialog.queryByText(/Blue 1 · Unowned sapphire/)).toBeNull()
    await user.selectOptions(slotMode, 'Exclude augments')
    expect(await dialog.findByRole('button', { name: 'Equip' })).toBeTruthy()
    expect(dialog.getAllByText('Wisdom +1').length).toBeGreaterThan(0)
    expect(dialog.queryByRole('button', { name: 'Equip with augments' })).toBeNull()
    await user.keyboard('{Escape}')

    const openPaths = async () => {
      await user.click(screen.getByRole('button', { name: 'Upgrade paths' }))
      return screen.getByRole('combobox', { name: 'Augments' })
    }
    await user.selectOptions(await openPaths(), 'Owned augments only')
    await user.click(screen.getByRole('button', { name: 'Find paths' }))
    expect(await screen.findByText('3 paths')).toBeTruthy()
    expect(screen.getByText('Owned sapphire', { exact: true })).toBeTruthy()
    expect(screen.getByText(/Blue 1 · Owned sapphire/)).toBeTruthy()
    expect(screen.queryByText(/Unowned sapphire/)).toBeNull()

    await user.selectOptions(await openPaths(), 'Exclude augments')
    await user.click(screen.getByRole('button', { name: 'Find paths' }))
    expect(await screen.findByText('1 path')).toBeTruthy()
    expect(screen.queryByText(/sapphire/i)).toBeNull()
    expect(screen.getByText('Upgrade helm', { exact: true })).toBeTruthy()
  })

  it.each([
    [gearPlannerSlots.mainHand, 'Long Sword', 'Dagger'],
    [gearPlannerSlots.offHand, 'Large Shield', 'Tower Shield'],
    [gearPlannerSlots.armor, 'Light Armor', 'Heavy Armor']
  ] as const)('prefers upgrades that keep the equipped type in %s', (slot, equippedType, alternateType) => {
    function candidate(name: string, type: string, modifier: number) {
      const gear = item(name, slot, name, 10, [{ name: 'Skill: Jump', modifier, bonus: 'Competence' }])
      return { ...gear, source: { ...gear.source, type } }
    }
    const equipped = candidate('Equipped', equippedType, 1)
    const setup = createGearPlannerSetup('a', 'A')
    setup.equipment[slot] = equipped
    const catalog = dataWithItems([
      equipped,
      candidate('Different type', alternateType, 10),
      candidate('Same type, smaller gain', equippedType, 2),
      candidate('Same type, greater gain', equippedType, 4)
    ])
    const search = searchUpgradePaths(
      setup,
      'Character',
      catalog,
      essenceData,
      { kind: 'Stat', objective: 'Skill: Jump', locked: [], protectedTiers: [], character: '' },
      new Map()
    )
    let step = search.next()
    while (!step.done) step = search.next()
    expect(step.value.map(({ name }) => name)).toEqual([
      'Same type, greater gain',
      'Same type, smaller gain',
      'Different type'
    ])
  })

  it('keeps a distinct augmented path only when it changes the loadout outcome', () => {
    const effectsAdded = [{ name: 'Skill: Jump', modifier: 8, bonus: 'Insight' }]
    const augment: GearPlannerAugment = {
      name: 'Insightful Jump',
      augmentType: 'Blue',
      minLevel: 10,
      effectsAdded,
      source: { name: 'Insightful Jump', augmentType: 'Blue', minLevel: 10, effectsAdded }
    }
    const helm = item(
      'head',
      'Head',
      'Socket Helm',
      10,
      [{ name: 'Dexterity', modifier: 4 }],
      [],
      [{ augmentType: 'Blue' }]
    )
    const belt = item('belt', 'Waist', 'Jump Belt', 10, [], ['Jump Set'])
    const setup = createGearPlannerSetup('a', 'Focus')
    setup.character.focusStats = ['Skill: Jump', 'Dexterity']
    setup.equipment.Waist = belt
    const pathsFor = (option: GearPlannerAugment) => {
      const catalog = dataWithItems([helm, belt], [option])
      catalog.standardSets = new Map([
        ['Acrobat Set', { name: 'Acrobat Set', thresholds: [{ threshold: 1, effects: [{ name: 'Dexterity', modifier: 2, bonus: 'Artifact' }] }] }],
        [
          'Jump Set',
          {
            name: 'Jump Set',
            thresholds: [{ threshold: 1, effects: [{ name: 'Skill: Jump', modifier: 10, bonus: 'Insight' }] }]
          }
        ]
      ])
      const search = searchUpgradePaths(
        setup,
        'Character',
        catalog,
        essenceData,
        { kind: 'Focus stats', objective: '', locked: [], protectedTiers: [], character: '' },
        new Map()
      )
      let step = search.next()
      while (!step.done) step = search.next()
      return step.value
    }
    expect(pathsFor(augment)).toMatchObject([{ name: 'Socket Helm', augments: [] }])
    expect(
      pathsFor({ ...augment, setBonus: [{ name: 'Another Set' }] }).map(({ augments }) => augments.length)
    ).toEqual([0])
    expect(pathsFor({ ...augment, setBonus: [{ name: 'Acrobat Set' }] }).map(({ augments }) => augments.length))
      .toEqual(expect.arrayContaining([0, 1]))
  })

  it('scores only usable skill changes when finding replacements', () => {
    const key = item('key', 'Trinket', 'Skeleton Key', 7, [{ name: 'Skill: Open Lock', modifier: 7 }])
    const gem = item('gem', 'Trinket', 'Gem', 7, [{ name: 'Jump', modifier: 3 }])
    const setup = createGearPlannerSetup('a', 'Fighter')
    setup.importedCharacter = { name: 'Fighter', classes: 'Fighter 7', level: 7, skipped: 0, modifiers: [], abilityModifiers: [], untrainedSkills: ['Skill: Open Lock'] }
    const catalog = dataWithItems([key, gem])
    const rows = () => [...findSlotReplacements(setup, 'Trinket', catalog, essenceData)].filter(r => r !== undefined)
    expect(rows().map(r => r.item.id)).toEqual(['gem'])
    setup.equipment.Trinket = key
    expect(rows()).toMatchObject([{ group: 'Straight upgrade', losses: [], comparable: false }])
    const stats = loadoutSnapshot(setup, 'Character', catalog, essenceData).Stats
    expect(comparisonRows(new Map(), stats)).toContainEqual(expect.objectContaining({ after: 'Requires training', delta: '—' }))
    setup.equipment.Trinket = null
    setup.importedCharacter.untrainedSkills = []
    expect(rows().map(r => r.item.id)).toEqual(['key', 'gem'])
  })

  it('compares same-slot replacements against overlapping bonuses and preserves unique effect losses', () => {
    const stat = (name: string, modifier: number) => ({ name, modifier, bonus: 'Enhancement' })
    const host = item('gloves', 'Hands', 'Original gloves', 10, [stat('Strength', 12), { name: 'Ghostly' }])
    const belt = item('belt', 'Waist', 'Belt', 10, [stat('Strength', 11)])
    const straight = item('upgrade', 'Hands', 'Upgrade', 10, [stat('Strength', 13), { name: 'Ghostly' }])
    const trade = item('trade', 'Hands', 'Trade', 10, [stat('Dexterity', 8)])
    const baseline = createGearPlannerSetup('a', 'Test')
    const setup = { ...baseline, equipment: { ...baseline.equipment, Hands: host, Waist: belt } }
    const paths = [
      ...findSlotReplacements(setup, 'Hands', dataWithItems([host, belt, straight, trade]), essenceData)
    ].filter((p) => p !== undefined)
    expect(paths).toHaveLength(2)
    expect(paths[0]).toMatchObject({ group: 'Straight upgrade', gains: [{ label: 'Strength', delta: '+1' }] })
    expect(paths[1].group).toBe('Worth a trade-off')
    expect(paths[1].losses.map(({ label, delta }) => [label, delta])).toEqual([
      ['Ghostly', 'Lost'],
      ['Strength', '-1']
    ])
    expect(shortlistReplacements(paths, 'Dexterity').map((p) => p.item.id)).toEqual(['trade'])
    expect(setup.equipment.Hands).toBe(host)
  })

  it('reveals every gain and trade-off from the slot upgrade overflow counts', async () => {
    const effects = (names: string[]) => names.map((name) => ({ name, modifier: 2, bonus: 'Enhancement' }))
    const old = item('old', 'Head', 'Old helm', 10, effects(['Strength', 'Wisdom', 'Dexterity']))
    const next = item('new', 'Head', 'New helm', 10, effects(['Charisma', 'Constitution', 'Intelligence']))
    await renderReadyPage(dataWithItems([old, next]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Old helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find upgrades' }))
    const user = userEvent.setup()
    for (const [label, stats] of [
      ['gains', ['Charisma +2', 'Constitution +2', 'Intelligence +2']],
      ['trade-offs', ['Dexterity -2', 'Strength -2', 'Wisdom -2']]
    ] as const) {
      const trigger = await screen.findByRole('button', { name: 'Show all 3 ' + label })
      await user.hover(trigger)
      const popup = await screen.findByRole('tooltip')
      expect(
        within(popup)
          .getAllByRole('listitem')
          .map((entry) => entry.textContent)
      ).toEqual(stats)
      await user.unhover(trigger)
      await waitFor(() => {
        expect(screen.queryByRole('tooltip')).toBeNull()
      })
    }
  })
  it('opens slot suggestions, previews a swap, then equips it on request', async () => {
    const helm = (name: string, modifier: number) =>
      item(name, 'Head', name, 10, [{ name: 'Wisdom', modifier, bonus: 'Enhancement' }])
    await renderReadyPage(dataWithItems([helm('Original helm', 5), helm('Better helm', 7)]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Original helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find upgrades' }))
    const suggestions = within(await screen.findByRole('dialog', { name: 'Find upgrades · Head' }))
    expect(suggestions.getByRole<HTMLOptionElement>('option', { name: 'Owned augments only' }).disabled).toBe(true)
    expect(await suggestions.findByText('Wisdom +2')).toBeTruthy()
    fireEvent.click(suggestions.getByRole('button', { name: 'Compare' }))
    const comparison = within(await screen.findByRole('dialog', { name: 'Compare loadouts' }))
    expect(comparison.getByRole('row', { name: /Wisdom/ }).textContent).toContain('+2')
    fireEvent.keyDown(comparison.getByRole('table'), { key: 'Escape', code: 'Escape' })
    const returned = within(await screen.findByRole('dialog', { name: 'Find upgrades · Head' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Original helm')
    fireEvent.click(returned.getByRole('button', { name: 'Equip' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Better helm')
  })

  it('ranks a stat against equipped bonuses and shows only effective improvements of the selected type', () => {
    const ranked = (id: string, slot: GearPlannerItem['slot'], rank: number, bonus: string) =>
      item(id, slot, id, 10, [{ name: 'Aim +' + String(rank), modifier: rank, bonus }])
    const current = ranked('Old', 'Head', 4, 'Enhancement')
    const baseline = createGearPlannerSetup('a', 'A')
    const setup = { ...baseline, equipment: { ...baseline.equipment, Head: current } }
    const catalog = dataWithItems([
      current,
      ranked('Higher', 'Head', 10, 'Enhancement'),
      ranked('Equal', 'Eyes', 4, 'Enhancement'),
      ranked('Lower', 'Eyes', 2, 'Enhancement'),
      ranked('Insightful', 'Eyes', 2, 'Insight')
    ])
    const run = (bonusType?: string) => {
      const iterator = searchUpgradePaths(
        setup,
        'Character',
        catalog,
        essenceData,
        { kind: 'Stat', objective: 'Aim', bonusType, locked: [], protectedTiers: [], character: '' },
        new Map()
      )
      let step = iterator.next()
      while (!step.done) step = iterator.next()
      return step.value
    }
    expect(run('enhancement')).toMatchObject([
      { name: 'Higher', delta: '+6', totals: '4 → 10', bonusChanges: ['Enhancement 4 → 10'] }
    ])
    expect(run('insight')).toMatchObject([{ name: 'Insightful', delta: '+2', totals: '4 → 6' }])
    expect(run().map((p) => p.name)).toEqual(['Higher', 'Insightful'])
  })

  it('respects indirect slot locks, protected set tiers and host limits for augment paths', () => {
    const strength = (modifier: number) => ({ name: 'Strength', modifier, bonus: 'Enhancement' })
    const baseline = createGearPlannerSetup('a', 'A')
    const shield = item('shield', 'Off Hand', 'Shield', 10, [], ['Test set'])
    const helm = item('helm', 'Head', 'Helm', 10, [strength(2)], [], [{ augmentType: 'Blue' }])
    const setup = { ...baseline, equipment: { ...baseline.equipment, 'Off Hand': shield, Head: helm } }
    const blade = { ...item('sword', 'Main Hand', 'Greatsword', 10, [strength(5)]), sourceFile: 'greatSword.json' }
    const augment = {
      name: 'Sapphire',
      augmentType: 'Blue',
      minLevel: 10,
      effectsAdded: [strength(4)],
      setBonus: [{ name: 'Test set' }],
      source: {}
    }
    const catalog = {
      ...dataWithItems(
        [blade, helm, shield],
        [
          augment,
          { ...augment, minLevel: 11, name: 'Too high' },
          { ...augment, augmentType: 'Red', name: 'Wrong color' }
        ]
      ),
      standardSets: new Map([
        [
          'Test set',
          {
            name: 'Test set',
            thresholds: [
              { threshold: 1, effects: [] },
              { threshold: 2, effects: [] }
            ]
          }
        ]
      ])
    }
    const base: PathRequest = { kind: 'Stat', objective: 'Strength', protectedTiers: [], locked: [], character: '' }
    const inventory = new TroveSnapshot()
    inventory.record('Greatsword', 'Alt (Backpack)', 'Alt', 1, 'BtC')
    inventory.record('Sapphire', 'Shared Bank', '', 1, 'BtA')
    const run = (request: PathRequest, stock = inventory, imported = stock.size > 0) => {
      const search = searchUpgradePaths(setup, 'Character', catalog, essenceData, request, stock, imported)
      let step = search.next()
      while (!step.done) step = search.next()
      return step.value
    }
    expect(run(base, new TroveSnapshot()).every(p => p.availability === undefined)).toBe(true)
    expect(run(base, new TroveSnapshot(), true).map(p => p.availability)).toEqual(['Farm', 'Farm'])
    expect(run(base).map((p) => [p.name, p.delta])).toEqual([
      ['Greatsword', '+3'],
      ['Sapphire', '+2']
    ])
    expect(run({ ...base, locked: ['Off Hand'] }).map((p) => p.name)).toEqual(['Sapphire'])
    expect(run({ ...base, protectedTiers: ['item:Test set:0'] }).map((p) => p.name)).toEqual(['Sapphire'])
    expect(run({ ...base, locked: ['Off Hand', 'Head'] })).toEqual([])
    expect(run({ ...base, kind: 'Set tier', objective: 'item:Test set:1' }).map((p) => p.name)).toEqual(['Sapphire'])
    expect(run({ ...base, kind: 'Set bonuses' })).toMatchObject([
      { name: 'Sapphire', delta: '1 tier activated', gainedTiers: ['Test set · 2-piece'] }
    ])
    const [bound, bank] = run({ ...base, character: 'Main' })
    expect(bound.availability).toBe('Farm')
    expect(bound.losses).toContain('Unequips Shield')
    expect(bound.location).toContain('Character-bound')
    expect(bank).toMatchObject({ availability: 'Collect', location: 'Shared Bank' })
  })

  it('duplicates a setup, compares a gear change, and reverses the delta when the baseline changes', async () => {
    const helm = item('helm', 'Head', 'Comparison Helm', 10, [
      { name: 'Doublestrike', modifier: '+8%', bonus: 'Enhancement' },
      { name: 'Deathblock' }
    ])
    await renderReadyPage(dataWithItems([helm]))
    const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
    await click('Compare')
    await click('Duplicate setup')
    await click('Select Head')
    await click('Equip Comparison Helm')
    await click('Compare')
    const dialog = within(await screen.findByRole('dialog', { name: 'Compare loadouts' }))
    expect(dialog.getByRole('row', { name: /Doublestrike/ }).textContent).toContain('+8%')
    expect(dialog.getByRole('row', { name: /Deathblock/ }).textContent).toContain('Gained')
    const select = dialog.getByLabelText<HTMLSelectElement>('Compare to')
    fireEvent.change(dialog.getByLabelText('Baseline'), { target: { value: select.value } })
    expect(dialog.getByRole('row', { name: /Doublestrike/ }).textContent).toContain('-8%')
    fireEvent.click(dialog.getByText('Gear (1)'))
    expect(dialog.getByRole('row', { name: /Comparison Helm/ }).textContent).toContain('Lost')
  })

  it('opens candidates only for clicked Head, Main Hand, and Off Hand slots', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head', gearPlannerSlots.head, 'Test Helm'),
        item('main', gearPlannerSlots.mainHand, 'Test Sword'),
        item('off', gearPlannerSlots.offHand, 'Test Shield')
      ])
    )

    for (const [slot, candidate] of [
      ['Head', 'Test Helm'],
      ['Main Hand', 'Test Sword'],
      ['Off Hand', 'Test Shield']
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: `Select ${slot}` }))
      expect(await screen.findByText(`Select item for ${slot}`)).toBeTruthy()
      expect(screen.getByText(candidate)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Back to equipment' }))
    }
  })

  it('shows a Wizard the catalog weapon types and grants Club without offering Scepter', async () => {
    const club = item('club', 'Main Hand', 'Crystalline Scepter')
    club.source.type = 'Club'
    const mace = item('mace', 'Main Hand', 'Scepter of Healing')
    mace.source.type = 'Heavy Mace'
    await renderReadyPage(dataWithItems([club, mace]))
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Character classes' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Wizard' }))
    fireEvent.click(screen.getByRole('button', { name: /One-handed weapons/ }))
    expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Club' })).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Heavy Mace' }).checked).toBe(false)
    expect(screen.queryByRole('checkbox', { name: 'Scepter' })).toBeNull()
  })

  it.each(['replace', 'clear'])(
    'keeps an unavailable saved filter empty until the player chooses to %s it',
    async (action) => {
      const setup = createGearPlannerSetup('saved', 'Saved build')
      setup.character.weapons = ['Scepter']
      localStorage.setItem(
        GEAR_PLANNER_STORAGE_KEY,
        JSON.stringify(createGearPlannerExport({ setups: [setup], activeSetupId: setup.id }))
      )
      const club = item('scepter', 'Main Hand', 'Crystalline Scepter')
      club.source.type = 'Club'
      const mace = item('mace', 'Main Hand', 'Scepter of Healing')
      mace.source.type = 'Heavy Mace'
      await renderReadyPage(dataWithItems([club, mace]))
      fireEvent.click(screen.getByRole('button', { name: 'Select Main Hand' }))
      expect(await screen.findByText(/Saved weapon filter unavailable: Scepter/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /^Equip / })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
      if (action === 'clear') {
        fireEvent.click(screen.getByRole('button', { name: 'Clear weapon filter' }))
      } else {
        fireEvent.click(screen.getByRole('button', { name: /One-handed weapons/ }))
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Club' }))
      }
      expect(await screen.findByRole('button', { name: 'Equip Crystalline Scepter' })).toBeTruthy()
      expect(Boolean(screen.queryByRole('button', { name: 'Equip Scepter of Healing' }))).toBe(action === 'clear')
      expect(screen.queryByText(/Saved weapon filter unavailable/)).toBeNull()
    }
  )

  it('keeps equipped Essence armor and updates its oath warning and material choices with character settings', async () => {
    await renderReadyPage(dataWithItems([]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Armor' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Essence Crafted Armor' }))
    const material = screen.getByRole('combobox', { name: 'Material' })
    fireEvent.click(material)
    fireEvent.click(await screen.findByRole('option', { name: 'Byeshk' }))
    fireEvent.click(screen.getByRole('button', { name: 'Character setup' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Character classes' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Druid' }))
    const armor = screen.getByTestId('gear-slot-Armor')
    expect(armor.textContent).toContain('Essence Crafted Armor')
    expect(armor.textContent).toContain('Violates Druidic Oath')
    fireEvent.click(material)
    expect((await screen.findByRole('option', { name: 'Byeshk' })).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('option', { name: 'Wood' }).getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow metal armor and shields' }))
    expect(armor.textContent).not.toContain('Violates Druidic Oath')
    expect((material as HTMLInputElement).value).toBe('Byeshk')
  })

  it('equips and configures a synthetic Essence Crafted item with current v2 effect data', async () => {
    await renderReadyPage(dataWithItems([]))

    fireEvent.click(screen.getByRole('button', { name: 'Select Main Hand' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Essence Crafted Weapon (Melee)' }))
    expect(screen.getByTestId('gear-slot-Main Hand').textContent).toContain('Essence Crafted Weapon (Melee)')
    expect(screen.getByRole('combobox', { name: 'Essence ML' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Material' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Prefix' })).toBeTruthy()

    fireEvent.click(screen.getByRole('combobox', { name: 'Prefix' }))
    fireEvent.click(await screen.findByRole('option', { name: /Split Prefix Test/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findAllByText(/Essence Crafting · prefix: Split Prefix Test/)).toHaveLength(2)
  })

  it('previews a Dampened upgrade and only replaces the item on confirmation', async () => {
    const current = item('dampened', 'Armor', 'Dampened Frozen Plate', 1, [
      { name: 'Enhancement Bonus', modifier: 3 },
      { name: 'Cold Guard' }
    ])
    const upgrade = item('cleansed', 'Armor', 'Frozen Plate', 6, [
      { name: 'Enhancement Bonus', modifier: 4 },
      { name: 'Physical Resistance Rating', modifier: 10 }
    ])
    current.source.baseStats = { hardness: 5, maxDurability: 60 }
    upgrade.source.baseStats = { hardness: 3, maxDurability: 50 }
    await renderReadyPage({
      ...dataWithItems([current, upgrade]),
      dampenedUpgrades: new Map([[current.id, upgrade]])
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select Armor' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Dampened Frozen Plate' }))
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: 'View Dampened upgrade' }))
      return within(screen.getByRole('dialog', { name: 'Confirm Dampened upgrade' }))
    }
    const preview = open()
    expect(preview.getByRole('row', { name: /Minimum level 1 6/ })).toBeTruthy()
    expect(preview.getByRole('row', { name: /Enhancement Bonus 3 4 \+1/ })).toBeTruthy()
    expect(preview.getByRole('row', { name: /Physical Resistance Rating.*\+10/ })).toBeTruthy()
    expect(preview.getByRole('row', { name: /Cold Guard.*Lost/ })).toBeTruthy()
    expect(preview.queryByRole('row', { name: /Hardness|Durability/ })).toBeNull()
    fireEvent.click(preview.getByRole('button', { name: 'Cancel' }))
    const equipped = screen.getByTestId('gear-slot-Armor')
    expect(equipped.textContent).toContain(current.source.name)

    fireEvent.click(open().getByRole('button', { name: 'Replace item' }))
    expect(equipped.textContent).toContain(upgrade.source.name)
    expect(equipped.textContent).not.toContain(current.source.name)
    expect(screen.queryByRole('button', { name: 'View Dampened upgrade' })).toBeNull()
    const saved = parsePersistedGearPlannerState(JSON.parse(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY) ?? '{}'))
    expect(saved.setups[0].equipment.Armor).toBe(upgrade.id)
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(equipped.textContent).toContain(current.source.name)
  })

  it('shows item upgrades immediately and lets the user apply and clear them', async () => {
    await renderReadyPage(dataWithItems([item('eyes', gearPlannerSlots.eyes, 'Test Goggles')]))
    fireEvent.click(screen.getByRole('button', { name: 'Select Eyes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Test Goggles' }))
    const card = within(screen.getByTestId('gear-item-editor'))
    const upgrades = within(card.getByRole('region', { name: 'Item upgrades' }))
    const selector = upgrades.getByRole('combobox', { name: 'Reaper Forge' })
    fireEvent.click(selector)
    fireEvent.click(await screen.findByRole('option', { name: 'Reaper Goggles Enchantment' }))
    expect(card.getByText('Attack Rolls 1 (Reaper)')).toBeTruthy()
    fireEvent.click(card.getByRole('button', { name: 'Clear Reaper Forge' }))
    expect(card.queryByText('Attack Rolls 1 (Reaper)')).toBeNull()
  })

  it('equips, replaces, and clears an item without altering another slot', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head-a', gearPlannerSlots.head, 'First Helm'),
        item('head-b', gearPlannerSlots.head, 'Second Helm'),
        item('ring', gearPlannerSlots.firstFinger, 'Independent Ring')
      ])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip First Helm' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('First Helm')

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change item' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Second Helm' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Second Helm')

    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Independent Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Clear Head from equipment' }))

    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')
    expect(screen.getByTestId('gear-slot-First Finger').textContent).toContain('Independent Ring')
  })

  it('updates effective reforging effects, Enchantments provenance, and augment controls in place', async () => {
    const baseSource = {
      name: 'Reforged Trinket',
      pageTitle: 'Reforged Trinket',
      minLevel: 10,
      enchantments: [{ name: 'Strength', modifier: '+4', bonus: 'Enhancement' }]
    }
    const upgradedSource = {
      name: 'Reforged Trinket',
      pageTitle: 'Reforged Trinket (Nearly Finished Upgraded)',
      minLevel: 10,
      enchantments: [{ name: 'Strength', modifier: '+6', bonus: 'Enhancement' }],
      augments: [{ augmentType: 'Blue', name: 'Reforged blue slot' }]
    }
    const sourceDatasets = [{ fileName: 'trinket.json', records: [baseSource, upgradedSource] }]
    const recipes: ReforgingEntry[] = [
      {
        item: 'Reforged Trinket',
        stage: 'Nearly Finished',
        cost: [{ name: 'Thread of Fate', quantity: 1 }],
        effectsAdded: []
      }
    ]
    const reforging = createGearPlannerReforgingData(recipes, sourceDatasets)
    const reforgedItem: GearPlannerItem = {
      id: 'reforged-trinket',
      slot: gearPlannerSlots.trinket,
      sourceFile: 'trinket.json',
      minimumLevel: 10,
      source: baseSource
    }
    await renderReadyPage({ ...dataWithItems([reforgedItem]), sourceDatasets, reforging })

    fireEvent.click(screen.getByRole('button', { name: 'Select Trinket' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Reforged Trinket' }))
    expect(screen.queryByTestId('augment-slot-reforged-trinket-0')).toBeNull()

    fireEvent.click(screen.getByLabelText('Nearly Finished applied'))
    expect(
      screen.getByTestId('equipped-effect-reforged-trinket:reforging-tier:nearly-finished:0').textContent
    ).toContain('+6')
    expect(screen.getByTestId('augment-slot-reforged-trinket-0')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findAllByText(/Reforging · Nearly Finished tier on Trinket: Reforged Trinket/)).toHaveLength(1)
  })

  it('limits results to 50 until more are requested', async () => {
    await renderReadyPage(
      dataWithItems(
        Array.from({ length: 51 }, (_, index) =>
          item(`head-${String(index)}`, gearPlannerSlots.head, `Result ${String(index)}`)
        )
      )
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    expect(await screen.findAllByRole('button', { name: /Equip Result/ })).toHaveLength(49)
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
    expect(await screen.findAllByRole('button', { name: /Equip Result/ })).toHaveLength(51)
  })

  it('shows the Enchantments tool empty state before gear is equipped', async () => {
    await renderReadyPage(data)

    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText('No enchantments yet')).toBeTruthy()
  })

  it('shows the Set Bonuses tool empty state before any set source is selected', async () => {
    await renderReadyPage(data)

    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('No set memberships yet')).toBeTruthy()
  })

  it('shows partial and active standard set progress, contributions, and Enchantments provenance', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head', gearPlannerSlots.head, 'Arcane Helm', 30, undefined, ['Arcane Barrier']),
        item('ring', gearPlannerSlots.firstFinger, 'Arcane Ring', 30, undefined, ['Arcane Barrier']),
        item('second-ring', gearPlannerSlots.secondFinger, 'Arcane Ring Two', 30, undefined, ['Arcane Barrier'])
      ])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Arcane Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Arcane Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))

    expect(await screen.findByText('2 contributions')).toBeTruthy()
    expect(screen.getByText('Head: Arcane Helm')).toBeTruthy()
    expect(screen.getByText('First Finger: Arcane Ring')).toBeTruthy()
    expect(screen.getByText('3-piece bonus')).toBeTruthy()
    expect(screen.getByText('Equip 1 more')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Second Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Arcane Ring Two' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('3 contributions')).toBeTruthy()
    expect(screen.getByText('Active')).toBeTruthy()
    expect(screen.getByText('Magical Resistance Rating Cap 30 (Artifact)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText(/Arcane Barrier · 3-piece bonus/)).toBeTruthy()
    expect(screen.getAllByText('Magical Resistance Rating Cap').length).toBeGreaterThan(0)
  })

  it('updates set memberships when an augment or its host item is cleared', async () => {
    const setAugment = {
      name: 'Set Augment: Arcane Barrier',
      augmentType: 'Colorless',
      minLevel: 1,
      effectsAdded: [],
      setBonus: [{ name: 'Arcane Barrier' }],
      source: { name: 'Set Augment: Arcane Barrier', augmentType: 'Colorless', minLevel: 1, effectsAdded: [] }
    }
    await renderReadyPage(
      dataWithItems(
        [
          item(
            'head',
            gearPlannerSlots.head,
            'Socketed Helm',
            30,
            undefined,
            [],
            [{ augmentType: 'Colorless', name: 'Colorless socket' }]
          )
        ],
        [setAugment]
      )
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Socketed Helm' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Colorless socket' }))
    fireEvent.click(await screen.findByRole('button', { name: /Set Augment: Arcane Barrier/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('1 contribution')).toBeTruthy()
    expect(screen.getByText('Head: Set Augment: Arcane Barrier on Socketed Helm')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Find members of Arcane Barrier' }))
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Item set' }).value).toBe('Arcane Barrier')
    expect(screen.getByText('Set Augment: Arcane Barrier · Colorless · ML 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear augment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('No set memberships yet')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Colorless socket' }))
    fireEvent.click(await screen.findByRole('button', { name: /Set Augment: Arcane Barrier/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear Head from equipment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('No set memberships yet')).toBeTruthy()
  })

  it('renders multiple and unresolved set memberships safely', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head', gearPlannerSlots.head, 'Unknown Helm', 10, undefined, ['Unknown Set']),
        item('ring', gearPlannerSlots.firstFinger, 'Arcane Ring', 10, undefined, ['Arcane Barrier'])
      ])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Unknown Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Arcane Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))

    const summary = within(await screen.findByRole('dialog'))
    expect(summary.getByText('Unknown Set')).toBeTruthy()
    expect(summary.getByText('Arcane Barrier')).toBeTruthy()
    expect(screen.getByText('Effect definition unavailable')).toBeTruthy()
  })

  it('updates summary and equipped-card conflict treatment as gear changes', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head', gearPlannerSlots.head, 'Ten Helm', 10, [
          { name: 'Strength', modifier: '+10', bonus: 'Enhancement' },
          { name: 'Doublestrike', modifier: '+14%', bonus: 'Enhancement' },
          { name: 'Weapon Damage', modifier: '2[W]', bonus: 'Enhancement' }
        ]),
        item('ring', gearPlannerSlots.firstFinger, 'Twelve Ring', 10, [
          { name: 'Strength', modifier: '+12', bonus: 'Enhancement' }
        ]),
        item('second-ring', gearPlannerSlots.secondFinger, 'Tie Ring', 10, [
          { name: 'Strength', modifier: '+10', bonus: 'Enhancement' }
        ])
      ])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Ten Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Twelve Ring' }))

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    expect(screen.getByTestId('equipped-effect-head:equipped-item:0').getAttribute('data-conflict-state')).toBe(
      'lesser'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    expect(screen.getByText('Overrides Head')).toBeTruthy()
    expect(screen.getByTestId('equipped-effect-ring:equipped-item:0').getAttribute('data-conflict-state')).toBe(
      'effective'
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText('Strength')).toBeTruthy()
    expect(screen.getAllByText('+12')).toHaveLength(2)
    const enchantments = within(screen.getByRole('dialog'))
    expect(enchantments.getByText('Doublestrike')).toBeTruthy()
    expect(enchantments.getAllByText('+14%')).toHaveLength(2)
    expect(enchantments.getAllByText(/^[+]?2\[W\]$/)).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear First Finger from equipment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    expect(screen.getByTestId('equipped-effect-head:equipped-item:0').getAttribute('data-conflict-state')).toBe('none')

    fireEvent.click(screen.getByRole('button', { name: 'Select Second Finger' }))
    expect(screen.queryByRole('button', { name: 'Equip Tie Ring' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show conflicting or lesser items' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Tie Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    expect(screen.getByTestId('equipped-effect-head:equipped-item:0').getAttribute('data-conflict-state')).toBe(
      'effective'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Select Second Finger' }))
    expect(screen.getByTestId('equipped-effect-second-ring:equipped-item:0').getAttribute('data-conflict-state')).toBe(
      'effective'
    )
  })

  it('previews each augment against the remaining loadout before replacing a socket', async () => {
    const effect = (name: string, modifier: number, bonus = 'Enhancement') => ({ name, bonus, modifier })
    const head = item(
      'head',
      'Head',
      'Socketed Helm',
      10,
      [],
      [],
      [
        { augmentType: 'Red', name: 'Left socket' },
        { augmentType: 'Red', name: 'Right socket' }
      ]
    )
    const necklace = item('neck', 'Neck', 'Stat Necklace', 10, [
      effect('Strength', 5),
      effect('Wisdom', 5),
      effect('Accuracy', 5),
      effect('Power', 5, 'Mythic')
    ])
    const gem = (name: string, effectsAdded: GearPlannerData['augments'][number]['effectsAdded']) => ({
      name,
      augmentType: 'Red',
      minLevel: 1,
      effectsAdded,
      source: { name }
    })
    const mixed = gem('Mixed Ruby', [effect('Strength', 6), effect('Wisdom', 5), effect('Accuracy', 4)])
    const strong = gem('Strong Ruby', [effect('Strength', 10)])
    const separate = gem('Independent Ruby', [effect('Strength', 1, 'Insight'), effect('Power', 2, 'Mythic')])
    await renderReadyPage(dataWithItems([head, necklace], [mixed, strong, separate]))
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Select Neck')
    click('Equip Stat Necklace')
    click('Select Head')
    click('Equip Socketed Helm')
    const socket = (name: string) => screen.getByRole<HTMLInputElement>('combobox', { name })
    const option = (name: RegExp) => within(screen.getByRole('button', { name }))
    fireEvent.click(socket('Left socket'))
    fireEvent.click(screen.getByRole('button', { name: /Mixed Ruby/ }))
    const selected = within(screen.getByTestId('augment-slot-head-0'))
    const enchantments = within(screen.getByRole('list', { name: 'Head enchantments' }))
    expect(enchantments.getAllByRole('listitem')).toHaveLength(3)
    expect(enchantments.getByText('Strength 6 (Enhancement)')).toBeTruthy()
    expect(selected.getByText('Overrides Neck')).toBeTruthy()
    expect(selected.getByText('Redundant (Neck)')).toBeTruthy()
    expect(selected.getByText('Overridden by Neck')).toBeTruthy()
    click('Clear augment')
    fireEvent.click(socket('Left socket'))
    fireEvent.click(screen.getByRole('button', { name: /Strong Ruby/ }))
    fireEvent.click(socket('Right socket'))
    expect(option(/Mixed Ruby/).queryByText('Upgrade')).toBeNull()
    expect(option(/Mixed Ruby/).getByText(/Strength 6 .*equipped 10/)).toBeTruthy()
    expect(option(/Independent Ruby/).queryByText(/Upgrade|Overpowered|Redundant/)).toBeNull()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    fireEvent.click(socket('Left socket'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search augments' }), { target: { value: 'Mixed Ruby' } })
    const preview = option(/Mixed Ruby/)
    expect(preview.getByText('Upgrade').closest('[title]')?.textContent).toContain(
      'Strength 6 (Enhancement) · equipped 5'
    )
    expect(preview.getByText('Redundant').closest('[title]')?.textContent).toContain(
      'Wisdom 5 (Enhancement) · equipped 5'
    )
    expect(preview.getByText('Overpowered').closest('[title]')?.textContent).toContain(
      'Accuracy 4 (Enhancement) · equipped 5'
    )
    expect(within(screen.getByTestId('augment-slot-head-0')).getAllByText('Strong Ruby').length).toBeGreaterThan(0)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(socket('Right socket').textContent).toBe('Select augment')
  })

  it('shows scoped effect headings and descriptions in the picker and selected slot', async () => {
    const stat = { name: 'Eldritch Blast: Pact Dice', modifier: '+1', bonus: 'Enhancement' }
    const ruby = {
      name: 'Pact Ruby',
      augmentType: 'Red',
      minLevel: 1,
      source: {},
      effectsAdded: [stat],
      presentation: [
        { name: 'Pact Magic', rows: [] },
        { name: stat.name, rows: [stat] }
      ],
      searchLabels: [stat.name]
    }
    const empty = {
      ...ruby,
      name: 'Seasonal Ruby',
      effectsAdded: [],
      presentation: [],
      fallbackDescription: 'A gift of winter.',
      searchLabels: []
    }
    const helm = item('head', 'Head', 'Socketed Helm', 10, [], [], [{ augmentType: 'Red', name: 'Ruby socket' }])
    const necklace = item('neck', 'Neck', 'Pact Necklace', 10, [{ ...stat, modifier: '+2' }])
    await renderReadyPage({ ...dataWithItems([helm, necklace], [ruby, empty]), augmentEnchantmentNames: [stat.name] })
    fireEvent.click(screen.getByRole('button', { name: 'Select Neck' }))
    fireEvent.click(screen.getByRole('button', { name: 'Equip Pact Necklace' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Equip Socketed Helm' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Ruby socket' }))
    const option = within(screen.getByRole('button', { name: /Pact Ruby/ }))
    expect(option.getByText('Pact Magic')).toBeTruthy()
    expect(option.getAllByText(/Eldritch Blast: Pact Dice/)).toHaveLength(1)
    expect(option.getByText(/Eldritch Blast: Pact Dice \+1 .*equipped \+2/)).toBeTruthy()
    expect(option.getByText('Overpowered')).toBeTruthy()
    expect(screen.getByText('A gift of winter.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Pact Ruby/ }))
    const slot = within(screen.getByTestId('augment-slot-head-0'))
    expect(slot.getByText('Pact Magic')).toBeTruthy()
    expect(slot.getByText('Eldritch Blast: Pact Dice +1 (Enhancement)')).toBeTruthy()
  })

  it('shows selectors only for published item augment slots and filters choices before search', async () => {
    const ruby = {
      name: 'Ruby of Strength',
      augmentType: 'Red',
      minLevel: 8,
      effectsAdded: [{ name: 'Strength', modifier: '+8', bonus: 'Enhancement' }],
      source: { name: 'Ruby of Strength', augmentType: 'Red', minLevel: 8, effectsAdded: [] }
    }
    const diamond = {
      name: 'Diamond of Strength',
      augmentType: 'Colorless',
      minLevel: 8,
      effectsAdded: [{ name: 'Strength', modifier: '+8', bonus: 'Insight' }],
      source: { name: 'Diamond of Strength', augmentType: 'Colorless', minLevel: 8, effectsAdded: [] }
    }
    const sapphire = {
      name: 'Sapphire of Strength',
      augmentType: 'Blue',
      minLevel: 8,
      effectsAdded: [{ name: 'Strength', modifier: '+8', bonus: 'Enhancement' }],
      source: { name: 'Sapphire of Strength', augmentType: 'Blue', minLevel: 8, effectsAdded: [] }
    }
    const head = {
      ...item('head', gearPlannerSlots.head, 'Socketed Helm', 10),
      source: {
        ...item('head', gearPlannerSlots.head, 'Socketed Helm', 10).source,
        augments: [{ augmentType: 'Red', name: 'Ruby socket' }]
      }
    }

    await renderReadyPage(
      dataWithItems([head, item('plain', gearPlannerSlots.neck, 'Plain Necklace')], [ruby, diamond, sapphire])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Socketed Helm' }))
    expect(screen.getByRole('combobox', { name: 'Ruby socket' })).toBeTruthy()

    fireEvent.click(screen.getByRole('combobox', { name: 'Ruby socket' }))
    expect(await screen.findByRole('button', { name: /Ruby of Strength/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Diamond of Strength/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Sapphire of Strength/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Ruby of Strength/ }))
    expect(await screen.findAllByText('Ruby of Strength')).toHaveLength(1)
    const stat = 'Strength +8 (Enhancement)'
    expect(within(screen.getByTestId('augment-slot-head-0')).getByText(stat)).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Head enchantments' })).getByText(stat)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText('Ruby of Strength slotted in Socketed Helm · Head / Ruby socket')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear Head from equipment' }))
    expect(screen.queryByText('Ruby of Strength')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Select Neck' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Plain Necklace' }))
    expect(screen.queryByRole('combobox', { name: 'Ruby socket' })).toBeNull()
  })

  it('shows filigree controls only on capable items and wires selections into Enchantments and Set Bonuses', async () => {
    const sentient = {
      ...item('sentient', gearPlannerSlots.mainHand, 'Sentient Dagger', 30),
      source: { ...item('sentient', gearPlannerSlots.mainHand, 'Sentient Dagger', 30).source, type: 'Dagger' }
    }
    const plain = item('plain', gearPlannerSlots.neck, 'Plain Necklace', 30)
    const selected: GearPlannerFiligree = {
      id: 'filigree-a',
      name: 'Filigree A',
      minimumLevel: 1,
      grouping: 'Test Filigree Set',
      source: { name: 'Filigree A', pageTitle: 'Filigree A', enchantments: [{ name: 'Strength', modifier: 2 }] }
    }
    const definition: GearPlannerFiligreeSetDefinition = {
      name: 'Test Filigree Set',
      thresholds: [{ threshold: 1, effects: [{ name: 'Melee Power', modifier: 5 }] }],
      source: { name: 'Test Filigree Set' }
    }
    await renderReadyPage(dataWithItems([sentient, plain], [], [selected], [definition]))

    fireEvent.click(screen.getByRole('button', { name: 'Select Neck' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Plain Necklace' }))
    expect(screen.queryByRole('button', { name: 'Manage filigrees for Plain Necklace' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select Main Hand' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Sentient Dagger' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage filigrees for Sentient Dagger' }))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Unlocked slots' }).value).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Select Filigree A' }))
    expect(within(screen.getByRole('region', { name: 'Slot 1' })).getByText('Strength 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close filigree selector' }))
    expect(within(screen.getByRole('list', { name: 'Main Hand enchantments' })).getByText(/Strength 2/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText(/Filigree A on Sentient Dagger · Main Hand \/ Filigree slot 1/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('Test Filigree Set')).toBeTruthy()
    expect(screen.getByText('Filigree Set')).toBeTruthy()
    expect(screen.getByText('Main Hand: Filigree A on Sentient Dagger / Filigree slot 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Find members of Test Filigree Set' }))
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Filigree set' }).value).toBe('Test Filigree Set')
    expect(screen.getByText('1 matching filigree')).toBeTruthy()
  })

  it('finds filigrees by effect across hosts and opens the chosen socket on a collapsed item', async () => {
    const blade = item('blade', 'Main Hand', 'Test Blade', 30)
    blade.source.type = 'Dagger'
    const ring = item('ring', 'First Finger', 'Test Ring', 30)
    ring.source.artifactType = 'Minor Artifact'
    const filigree = (id: string, effect: string): GearPlannerFiligree => ({
      id,
      name: id,
      minimumLevel: 1,
      grouping: 'Test Set',
      source: { name: id, enchantments: [{ name: effect, modifier: 2 }] }
    })
    const shard = filigree('Amber Shard', 'Healing Amplification')
    const rare = filigree('Amber Shard (Rare)', 'Healing Amplification')
    await renderReadyPage(dataWithItems([blade, ring], [], [shard, rare, filigree('Other Shard', 'Dodge')]))
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    for (const [host, index] of [
      [blade, 1],
      [ring, 2]
    ] as const) {
      click('Select ' + host.slot)
      click('Equip ' + host.source.name)
      click('Manage filigrees for ' + host.source.name)
      if (index > 1)
        fireEvent.change(screen.getByRole('combobox', { name: 'Unlocked slots' }), { target: { value: String(index) } })
      click('Select Amber Shard')
      click('Close filigree selector')
    }
    click('Collapse details')
    click('Select Main Hand')
    const find = () => {
      click('Find gear')
      fireEvent.click(screen.getByRole('radio', { name: 'Filigrees' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Search filigrees' }), {
        target: { value: '  AMPLIFICATION ' }
      })
    }
    find()
    expect(screen.getByText('2 matching filigrees')).toBeTruthy()
    expect(screen.queryByText('Other Shard')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Equipped only' }))
    expect(screen.queryByText('Amber Shard (Rare)')).toBeNull()
    expect(screen.getByRole('button', { name: 'Test Blade · Main Hand · Slot 1' })).toBeTruthy()
    click('Test Ring · First Finger · Slot 2')
    const dialog = within(screen.getByRole('dialog', { name: 'Filigrees — Test Ring' }))
    expect(dialog.getByRole('heading', { name: 'Slot 2' })).toBeTruthy()
    expect(dialog.getByRole('button', { name: 'Filigree slot 2' }).getAttribute('aria-pressed')).toBe('true')
    click('Clear filigree')
    click('Close filigree selector')
    expect(within(screen.getByTestId('gear-item-editor')).getByText('Test Ring')).toBeTruthy()
    find()
    expect(screen.queryByRole('button', { name: 'Test Ring · First Finger · Slot 2' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Test Blade · Main Hand · Slot 1' })).toBeTruthy()
  })

  it('shows Deck of Many Curses controls only for eligible items and keeps selections in summaries and setups', async () => {
    const lesser: GearPlannerCurse = {
      id: 'Curse of Lesser Strength',
      name: 'Curse of Lesser Strength',
      type: 'Common',
      enchantments: [{ name: 'Strength', modifier: '+1', bonus: 'Fortune' }],
      source: { name: 'Curse of Lesser Strength', type: 'Common' }
    }
    const greater: GearPlannerCurse = {
      id: 'Curse of Greater Strength',
      name: 'Curse of Greater Strength',
      type: 'Rare',
      enchantments: [{ name: 'Strength', modifier: '+2', bonus: 'Fortune' }, { name: 'Ghostly' }],
      source: { name: 'Curse of Greater Strength', type: 'Rare' }
    }
    await renderReadyPage(
      dataWithItems(
        [
          item('head', gearPlannerSlots.head, 'Cursed Helm'),
          item('ring', gearPlannerSlots.firstFinger, 'Fortune Ring', 10, [
            { name: 'Strength', modifier: '+1', bonus: 'Fortune' }
          ]),
          item('quiver', gearPlannerSlots.quiver, 'Plain Quiver')
        ],
        [],
        [],
        [],
        [lesser, greater]
      )
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Cursed Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Fortune Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Quiver' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Plain Quiver' }))

    expect(screen.queryByRole('button', { name: 'Manage curses for Plain Quiver' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage curses for Cursed Helm' }))
    expect(await screen.findByText('Rare')).toBeTruthy()
    expect(screen.getByText('Strength +2 (Fortune)')).toBeTruthy()
    expect(screen.getByText('Upgrade')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Select Curse of Greater Strength' }))

    expect(screen.getByTestId('selected-curse-head').textContent).toContain('Curse of Greater Strength')
    expect(screen.getByTestId('selected-curse-head').textContent).toContain('Ghostly')
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findAllByText('Curse of Greater Strength on Head')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))

    fireEvent.click(screen.getByRole('button', { name: 'Manage curses for Cursed Helm' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Select Curse of Lesser Strength' }))
    expect(screen.getByTestId('selected-curse-head').textContent).toContain('Curse of Lesser Strength')
    fireEvent.click(screen.getByRole('button', { name: 'Clear curse' }))
    expect(screen.queryByTestId('selected-curse-head')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Manage curses for Cursed Helm' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Select Curse of Greater Strength' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add setup' }))
    expect(screen.queryByTestId('selected-curse-head')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Default Setup' }))
    expect(screen.getByTestId('selected-curse-head').textContent).toContain('Curse of Greater Strength')
  })

  it('automatically carries over browser setups, opens the active loadout and keeps later v2 edits on reload', async () => {
    const head = item('helm', 'Head', 'Legacy helm')
    const catalog = dataWithItems([head])
    const raw = JSON.stringify({
      characterSetups: [
        { id: 'first', name: 'Questing', slots: {} },
        { id: 'raid', name: 'Raiding', slots: { Head: { name: 'Legacy helm' }, Neck: { name: 'Retired necklace' } } }
      ],
      activeSetupId: 'raid'
    })
    localStorage.setItem('gearPlannerState', raw)
    await renderReadyPage(catalog)
    expect(screen.getByRole('tab', { name: 'Raiding' }).getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByTestId('gear-item-editor')).getByText('Legacy helm')).toBeTruthy()
    expect(screen.getByText('Carried over 2 legacy Gear Planner setups.')).toBeTruthy()
    expect(screen.getByText(/could not uniquely match Retired necklace/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Head from equipment' }))
    cleanup()
    await renderReadyPage(catalog)
    expect(screen.getByRole('tab', { name: 'Raiding' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByText('Carried over 2 legacy Gear Planner setups.')).toBeNull()
    expect(screen.getByTestId('gear-slot-Head').textContent).not.toContain('Legacy helm')
    expect(localStorage.getItem('gearPlannerState')).toBe(raw)
  })

  it('restores a persisted curse selection into its item card and Enchantments Workspace', async () => {
    const selected: GearPlannerCurse = {
      id: 'Curse of Restoration',
      name: 'Curse of Restoration',
      type: 'Uncommon',
      enchantments: [{ name: 'Strength', modifier: '+2', bonus: 'Fortune' }],
      source: { name: 'Curse of Restoration', type: 'Uncommon' }
    }
    const head = item('restored-head', gearPlannerSlots.head, 'Restored Helm')
    const equipment = Object.fromEntries(gearPlannerCharacterSlots.map((slot) => [slot, null])) as Record<
      (typeof gearPlannerCharacterSlots)[number],
      string | null
    >
    equipment.Head = head.id
    localStorage.setItem(
      GEAR_PLANNER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        activeSetupId: 'restored',
        setups: [
          {
            id: 'restored',
            name: 'Restored setup',
            minimumLevel: 1,
            maximumLevel: 36,
            equipment,
            selectedAugments: [],
            selectedCurses: [{ itemId: head.id, curseId: selected.id }]
          }
        ]
      })
    )

    await renderReadyPage(dataWithItems([head], [], [], [], [selected]))
    expect(screen.getByTestId('selected-curse-restored-head').textContent).toContain('Curse of Restoration')
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText('Curse of Restoration on Head')).toBeTruthy()
  })

  it('identifies minor artifacts in the browser and equipped editor and rejects a second artifact', async () => {
    const first = {
      ...item('artifact-a', gearPlannerSlots.firstFinger, 'First Artifact', 30),
      source: {
        ...item('artifact-a', gearPlannerSlots.firstFinger, 'First Artifact', 30).source,
        artifactType: 'Minor'
      }
    }
    const second = {
      ...item('artifact-b', gearPlannerSlots.secondFinger, 'Second Artifact', 30),
      source: {
        ...item('artifact-b', gearPlannerSlots.secondFinger, 'Second Artifact', 30).source,
        artifactType: 'Minor'
      }
    }
    await renderReadyPage(dataWithItems([first, second]))

    fireEvent.click(screen.getByRole('button', { name: 'Select First Finger' }))
    const equipFirst = await screen.findByRole('button', { name: 'Equip First Artifact' })
    expect(equipFirst.closest('li')?.textContent).toContain('Minor Artifact')
    fireEvent.click(equipFirst)
    expect(within(screen.getByTestId('gear-item-editor')).getByText(/ML 30 .* Minor Artifact/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Select Second Finger' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Second Artifact' }))
    expect(await screen.findByText('Only one minor artifact can be equipped at a time.')).toBeTruthy()
    expect(screen.getByTestId('gear-slot-First Finger').textContent).toContain('First Artifact')
    expect(screen.getByTestId('gear-slot-Second Finger').textContent).toContain('Empty')
  })

  it('adds, switches, renames, clears, and safely deletes compact setup tabs', async () => {
    await renderReadyPage(
      dataWithItems([
        item('head-one', gearPlannerSlots.head, 'First Setup Helm'),
        item('head-two', gearPlannerSlots.head, 'Second Setup Helm')
      ])
    )

    expect(screen.getByRole('tab', { name: 'Default Setup' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip First Setup Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add setup' }))

    expect(screen.getByRole('tab', { name: 'New Setup 2' })).toBeTruthy()
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Second Setup Helm' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Default Setup' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('First Setup Helm')

    fireEvent.click(screen.getByRole('button', { name: 'Rename active setup' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Setup name' }), { target: { value: '  Raid plan  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(screen.getByRole('tab', { name: 'Raid plan' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Setup actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clear setup…' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('First Setup Helm')
    fireEvent.click(screen.getByRole('button', { name: 'Clear setup' }))
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Empty')
    fireEvent.click(screen.getByRole('button', { name: 'Setup actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete setup…' }))
    expect(await screen.findByText('Delete setup?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete setup' }))
    expect(screen.queryByRole('tab', { name: 'Raid plan' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'New Setup 2' })).toBeTruthy()
  })

  it('exposes JSON actions and replaces setups only after a valid import resolves', async () => {
    await renderReadyPage(dataWithItems([item('imported-head', gearPlannerSlots.head, 'Imported Helm')]))
    fireEvent.click(screen.getByRole('button', { name: 'Sharing' }))
    expect(await screen.findByRole('button', { name: 'Download JSON' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Review backup' })).toBeTruthy()

    const equipment = Object.fromEntries(gearPlannerCharacterSlots.map((slot) => [slot, null])) as Record<
      (typeof gearPlannerCharacterSlots)[number],
      string | null
    >
    equipment.Head = 'imported-head'
    const file = new File(
      [
        JSON.stringify({
          version: 1,
          activeSetupId: 'imported',
          setups: [
            {
              id: 'imported',
              name: 'Imported setup',
              minimumLevel: 1,
              maximumLevel: 36,
              equipment,
              selectedAugments: []
            }
          ]
        })
      ],
      'gear-planner.json',
      { type: 'application/json' }
    )
    const input = document.querySelector('input[type="file"]')
    expect(input).toBeTruthy()
    fireEvent.change(input as HTMLInputElement, { target: { files: [file] } })

    const review = await screen.findByRole('dialog', { name: 'Replace current setups?' })
    expect(screen.queryByRole('tab', { name: 'Imported setup', hidden: true })).toBeNull()
    fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('tab', { name: 'Default Setup', hidden: true })).toBeTruthy()
    const remote = createGearPlannerSetup('remote', 'Other tab setup')
    const saved = createGearPlannerExport(createDefaultGearPlannerState())
    const remoteSave = createGearPlannerExport({ setups: [remote], activeSetupId: remote.id })
    localStorage.setItem(GEAR_PLANNER_STORAGE_KEY, JSON.stringify({ ...saved, setups: [...saved.setups, ...remoteSave.setups] }))
    const paste = screen.getByLabelText<HTMLTextAreaElement>('Paste Gear Planner JSON')
    fireEvent.change(paste, { target: { value: paste.value + '\n' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review backup' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Replace setups' }))
    expect(await screen.findByRole('tab', { name: 'Imported setup' })).toBeTruthy()
    expect(screen.getByTestId('gear-slot-Head').textContent).toContain('Imported Helm')
    expect(screen.queryByRole('tab', { name: 'Default Setup' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo plan edit' }))
    expect(await screen.findByRole('tab', { name: 'Other tab setup' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Default Setup' })).toBeTruthy()
    await waitFor(() => {
      expect(localStorage.getItem(GEAR_PLANNER_STORAGE_KEY)).toContain('Other tab setup')
    })
  })

  it('recalculates set tools from the newly active setup', async () => {
    await renderReadyPage(
      dataWithItems([
        item(
          'set-head',
          gearPlannerSlots.head,
          'Set Helm',
          30,
          [{ name: 'Strength', modifier: 2 }],
          ['Arcane Barrier']
        ),
        item('plain-head', gearPlannerSlots.head, 'Plain Helm', 30, [{ name: 'Dexterity', modifier: 2 }])
      ])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Set Helm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add setup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Head' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Equip Plain Helm' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Default Setup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('1 contribution')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('tab', { name: 'New Setup 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set Bonuses' }))
    expect(await screen.findByText('No set memberships yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace tool' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enchantments' }))
    expect(await screen.findByText('Dexterity')).toBeTruthy()
  })
})

it('distinguishes same-name set tiers in upgrade choices and comparison rows', async () => {
  const { resolveGearPlannerSetState, setTierOption } = await import('./sets')
  const name = 'Find the balance...'
  const definitions = new Map([64, 65].map(id => [id, { name, thresholds: [{ threshold: 1, effects: [] }] }]))
  const member = (id: number, slot: 'Main Hand' | 'Off Hand', label: string) => {
    const base = item(String(id), slot, label, 15)
    return { ...base, source: { ...base.source, setBonus: [{ id, name }] } }
  }
  const first = member(64, 'Main Hand', 'Sunken Obscurity')
  const second = member(65, 'Off Hand', 'Sunken Blasphemy')
  const setup = createGearPlannerSetup('sunken', 'Sunken')
  const equipment = { ...setup.equipment, 'Main Hand': first, 'Off Hand': second }
  const options = resolveGearPlannerSetState(equipment, {}, definitions).sets.map(s => setTierOption(s, s.thresholds[0]))
  expect(new Set(options.map(o => o.value)).size).toBe(2)
  expect(new Set(options.map(o => o.label)).size).toBe(2)
  const catalog = { ...dataWithItems([first, second]), standardSets: definitions }
  const snapshot = (hand: 'Main Hand' | 'Off Hand') =>
    loadoutSnapshot({ ...setup, equipment: { ...equipment, [hand]: null } }, 'Character', catalog, essenceData).Sets
  expect(comparisonRows(snapshot('Off Hand'), snapshot('Main Hand')).map(r => r.delta).sort()).toEqual(['Gained', 'Lost'])
})

it.each([
  ['%', 9.875, 10.25, '+1%'],
  ['%', 9.25, 9.875, ''],
  ['[W]', 1.5, 2, '+0.5[W]']
] as const)('uses the visible change for stat and focus paths (%s, %s to %s)', (unit, from, to, expected) => {
  const stat = unit === '%' ? 'Dodge' : 'Weapon Damage'
  const helm = (name: string, amount: number) => item(name, 'Head', name, 1,
    [{ name: stat, modifier: String(amount) + unit, calculationValue: amount, bonus: 'Enhancement' }])
  const old = helm('Original', from)
  const next = helm('Replacement', to)
  const setup = createGearPlannerSetup('test', 'Test')
  setup.equipment.Head = old
  setup.character.focusStats = [stat]
  for (const kind of ['Stat', 'Focus stats'] as const) {
    const search = searchUpgradePaths(setup, 'Character', dataWithItems([old, next]), essenceData,
      { kind, objective: stat, locked: [], protectedTiers: [], character: '' }, new Map())
    let result = search.next()
    while (!result.done) result = search.next()
    expect(result.value).toHaveLength(expected ? 1 : 0)
    if (expected) {
      expect(result.value[0].focus[0].delta).toBe(parseFloat(expected))
      if (kind === 'Stat') expect(result.value[0].delta).toBe(expected)
    }
  }
})
