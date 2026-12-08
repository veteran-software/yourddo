// @vitest-environment jsdom

import { BrowserRouter, createMemoryRouter, RouterProvider } from 'react-router-dom'
import { MantineProvider } from '@mantine/core'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  loadHeroicGreenSteelInitialData,
  loadHeroicGreenSteelRecipeData,
  loadHeroicGreenSteelTier2Data,
  loadHeroicGreenSteelTier3Data
} from './data.ts'
import type {
  HgsBaseItem,
  HgsEffect,
  HgsIngredient,
  HgsInitialData,
  HgsRecipe,
  HgsRecipeData,
  HgsSpell,
  HgsTier2Data,
  HgsTier3Data,
  HgsTierOption
} from './heroicGreenSteel.types.ts'
import { EffectDetails } from './components/EffectDetails'
import { nativeEffects } from './nativeData'
import HeroicGreenSteelPage from './HeroicGreenSteelPage.tsx'
import { emptyHgsSelection } from './logic.ts'
import { sortHgsSelectOptions } from './selectOptions.ts'
import { encodeHgsPermalink, formatHgsJsonBuild } from './sharing.ts'

const browserMocks = vi.hoisted(() => ({ copyText: vi.fn().mockResolvedValue(undefined) }))

vi.mock('../../shared/serialization/browser.ts', () => ({
  copyText: browserMocks.copyText,
  downloadTextFile: vi.fn(),
  readTextFile: vi.fn()
}))

vi.mock('./data.ts', () => ({
  loadHeroicGreenSteelInitialData: vi.fn(),
  loadHeroicGreenSteelTier2Data: vi.fn(),
  loadHeroicGreenSteelTier3Data: vi.fn(),
  loadHeroicGreenSteelRecipeData: vi.fn()
}))

const effect: HgsEffect = {
  id: 1,
  displayName: 'Electric Spell Critical Chance +14%',
  description: 'Raises your electric spell critical chance.',
  enchantments: [{ name: 'Electric Spell Critical Chance', value: 14, unit: 'percent', bonusType: 'Equipment' }],
  procs: []
}
const acidResistance: HgsEffect = {
  id: 2,
  displayName: 'Acid Resistance +10%',
  description: '',
  enchantments: [{ name: 'Acid Resistance', value: 10, unit: 'percent' }],
  procs: []
}
const greaterDisruption: HgsEffect = {
  id: 3,
  displayName: 'Greater Disruption',
  description: '',
  enchantments: [],
  procs: []
}
const spell: HgsSpell = {
  id: 2,
  name: 'Earthgrab',
  description: '<rgb=#fff>Grabs a target.</rgb>',
  casterLevel: 16,
  charges: 2,
  rechargePerDay: 2
}
const alarm: HgsSpell = { ...spell, id: 4, name: 'Alarm' }
const weapon: HgsBaseItem = {
  id: 10,
  name: 'Green Steel Dagger',
  description: 'A crafted sword.',
  recipeId: 100,
  type: 'weapon',
  weaponType: 'Dagger'
}
const equipment: HgsBaseItem = {
  id: 11,
  name: 'Green Steel Goggles',
  description: 'Crafted goggles.',
  recipeId: 105,
  type: 'equipment'
}
const greatAxe: HgsBaseItem = {
  ...weapon,
  id: 12,
  name: 'Green Steel Great Axe',
  recipeId: 101,
  weaponType: 'Great Axe'
}
const longsword: HgsBaseItem = {
  ...weapon,
  id: 13,
  name: 'Green Steel Longsword',
  recipeId: 102,
  weaponType: 'Longsword'
}
const belt: HgsBaseItem = { ...equipment, id: 14, name: 'Green Steel Belt', recipeId: 103 }
const option = (id: number, overrides: Partial<HgsTierOption> = {}): HgsTierOption => ({
  id,
  name: `Upgrade ${id.toString()}`,
  type: 'weapon',
  essence: 'Material',
  focus: 'Earth',
  gem: 'Dominion',
  effectIds: [1],
  recipeId: id + 100,
  ...overrides
})
const tier1 = option(20)
const tier2 = option(30, { requiresFocus: 'Earth', aspect: 'Mineral', spellId: 2 })
const basic = option(40)
const focused = option(41, { requiresAspect: 'Mineral', shardType: 'compound', focuses: ['Earth', 'Positive Energy'] })
const tier1Air = option(21, { focus: 'Air', effectIds: [2] })
const tier1Fire = option(22, { focus: 'Fire', effectIds: [3] })
const tier1Equipment = option(23, { type: 'equipment' })
const tier2Air = option(31, { focus: 'Air', requiresFocus: 'Air', aspect: 'Mineral', spellId: 4, effectIds: [2] })
const tier2Fire = option(32, { focus: 'Fire', requiresFocus: 'Fire', aspect: 'Ash', effectIds: [3] })
const basicAir = option(42, { focus: 'Air', effectIds: [2] })
const basicFire = option(43, { focus: 'Fire', effectIds: [3] })
const focusedAir = option(44, {
  focus: 'Air',
  requiresAspect: 'Mineral',
  shardType: 'compound',
  focuses: ['Air'],
  effectIds: [2]
})
const focusedFire = option(45, {
  focus: 'Fire',
  requiresAspect: 'Ash',
  shardType: 'compound',
  focuses: ['Fire'],
  effectIds: [3]
})

const manifest = {
  schemaVersion: 1 as const,
  system: 'heroic-green-steel' as const,
  sourceVersion: 'test',
  devices: {
    base: { id: 1, name: 'Eldritch Altar of Fecundity' },
    tier1: { id: 2, name: 'Altar of Invasion' },
    tier2: { id: 3, name: 'Altar of Subjugation' },
    tier3: { id: 4, name: 'Altar of Devastation' }
  },
  resources: {
    baseItems: 'base-items.json',
    effects: 'effects.json',
    spells: 'spells.json',
    ingredients: 'ingredients.json',
    tiers: {
      tier1: 'tiers/tier1.json',
      tier2: 'tiers/tier2.json',
      tier3Basic: 'tiers/tier3-basic.json',
      tier3Focused: 'tiers/tier3-focused.json'
    },
    recipes: {
      base: 'recipes/base.json',
      tier1: 'recipes/tier1.json',
      tier2: 'recipes/tier2.json',
      tier3: 'recipes/tier3.json'
    }
  }
}

const initialData: HgsInitialData = {
  manifest,
  baseItems: [longsword, equipment, weapon, belt, greatAxe],
  effects: [effect, acidResistance, greaterDisruption],
  tier1: [tier1Fire, tier1, tier1Equipment, tier1Air],
  baseItemById: new Map([
    [weapon.id, weapon],
    [equipment.id, equipment],
    [greatAxe.id, greatAxe],
    [longsword.id, longsword],
    [belt.id, belt]
  ]),
  effectById: new Map([
    [effect.id, effect],
    [acidResistance.id, acidResistance],
    [greaterDisruption.id, greaterDisruption]
  ]),
  tier1ById: new Map([
    [tier1.id, tier1],
    [tier1Air.id, tier1Air],
    [tier1Fire.id, tier1Fire],
    [tier1Equipment.id, tier1Equipment]
  ])
}
const tier2Data: HgsTier2Data = {
  tier2: [tier2Fire, tier2, tier2Air],
  spells: [spell, alarm],
  tier2ById: new Map([
    [tier2.id, tier2],
    [tier2Air.id, tier2Air],
    [tier2Fire.id, tier2Fire]
  ]),
  spellById: new Map([
    [spell.id, spell],
    [alarm.id, alarm]
  ])
}
const tier3Data: HgsTier3Data = {
  tier3Basic: [basicFire, basic, basicAir],
  tier3Focused: [focusedFire, focused, focusedAir],
  tier3BasicById: new Map([
    [basic.id, basic],
    [basicAir.id, basicAir],
    [basicFire.id, basicFire]
  ]),
  tier3FocusedById: new Map([
    [focused.id, focused],
    [focusedAir.id, focusedAir],
    [focusedFire.id, focusedFire]
  ])
}
const ingredient: HgsIngredient = { id: 500, name: 'Large Devil Scales', description: '' }
const recipe = (id: number, device: HgsRecipe['device']): HgsRecipe => ({
  id,
  name: `Recipe ${id.toString()}`,
  device,
  ingredients: [{ ingredientId: ingredient.id, quantity: 1 }]
})
const recipeData: HgsRecipeData = {
  ingredients: [ingredient],
  recipes: [recipe(100, 'base'), recipe(120, 'tier1'), recipe(130, 'tier2'), recipe(140, 'tier3')],
  ingredientById: new Map([[ingredient.id, ingredient]]),
  recipeById: new Map([
    [100, recipe(100, 'base')],
    [120, recipe(120, 'tier1')],
    [130, recipe(130, 'tier2')],
    [140, recipe(140, 'tier3')]
  ])
}

const renderPage = () =>
  render(
    <MantineProvider env='test'>
      <BrowserRouter><HeroicGreenSteelPage /></BrowserRouter>
    </MantineProvider>
  )

let desktopViewport = true

const choose = async (user: ReturnType<typeof userEvent.setup>, label: string, optionName: RegExp) => {
  const input = await screen.findByRole('combobox', { name: label })
  await user.click(input)
  await user.click(await screen.findByRole('option', { name: optionName }))
}

const optionLabels = () => screen.getAllByRole('option').map((optionElement) => optionElement.textContent)

const tierOptionLabels = ['Acid Resistance +10%', 'Electric Spell Critical Chance +14%', 'Greater Disruption']

beforeAll(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: desktopViewport && query.includes('75em'),
      media: query,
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
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  desktopViewport = true
})

afterAll(() => vi.unstubAllGlobals())

const mockLoadedData = () => {
  vi.mocked(loadHeroicGreenSteelInitialData).mockResolvedValue(initialData)
  vi.mocked(loadHeroicGreenSteelTier2Data).mockResolvedValue(tier2Data)
  vi.mocked(loadHeroicGreenSteelTier3Data).mockResolvedValue(tier3Data)
  vi.mocked(loadHeroicGreenSteelRecipeData).mockResolvedValue(recipeData)
}

describe('HeroicGreenSteelPage', () => {
  it('displays the Slay Living save damage discrepancy once in effect details', async () => {
    const note = { stat: 'Damage on successful save', stated: '3d8+9', mechanical: '9d3+90', unit: 'dice' }
    const effects = nativeEffects([
      {
        id: 1,
        displayName: 'Slay Living',
        enchantments: [],
        knownDiscrepancies: [{ ...note, field: 'procs[0].description' }],
        procs: [{ trigger: 'OnHit', outcomes: [], knownDiscrepancies: [{ ...note, field: 'description' }] }]
      }
    ])
    render(
      <MantineProvider>
        <EffectDetails effects={effects} />
      </MantineProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Slay Living' }))
    const notes = await screen.findByRole('complementary', { name: 'Known in-game discrepancies' })
    expect(within(notes).getByText('Damage on successful save: stated 3d8+9, actual 9d3+90.')).toBeTruthy()
  })

  it('opens the recipe example while loading and returns focus on dismissal', async () => {
    vi.mocked(loadHeroicGreenSteelInitialData).mockReturnValue(new Promise(() => undefined))
    const user = userEvent.setup()
    renderPage()
    const trigger = screen.getByRole('button', { name: 'Recipe example' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(trigger)
    const dialog = within(screen.getByRole('dialog', { name: 'Recipe example' }))
    expect(dialog.getByRole('heading', { name: 'Craft a Green Steel Maul with Greater Disruption' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('keeps the heading visible while the initial data loads', () => {
    vi.mocked(loadHeroicGreenSteelInitialData).mockReturnValue(new Promise(() => undefined))
    renderPage()
    expect(screen.getByRole('heading', { name: 'Heroic Green Steel Crafting' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Loading Heroic Green Steel')
  })

  it('shows an initial-load error and retries only that boundary', async () => {
    vi.mocked(loadHeroicGreenSteelInitialData)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(initialData)
    renderPage()
    expect(await screen.findByRole('alert')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('combobox', { name: 'Green Steel base item' })).toBeTruthy()
    expect(loadHeroicGreenSteelInitialData).toHaveBeenCalledTimes(2)
  })

  it.each([2, 3])('waits for explicit retry after a Tier %i load fails', async tier => {
    mockLoadedData()
    const failed = tier === 2 ? loadHeroicGreenSteelTier2Data : loadHeroicGreenSteelTier3Data
    const other = tier === 2 ? loadHeroicGreenSteelTier3Data : loadHeroicGreenSteelTier2Data
    vi.mocked(failed).mockRejectedValueOnce(new Error('Offline'))
    renderPage()
    const user = userEvent.setup()
    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await screen.findByText('Tier ' + String(tier) + ' upgrades could not be loaded.')
    expect(failed).toHaveBeenCalledTimes(1)
    await user.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    expect(await screen.findByRole('combobox', { name: 'Tier 2 upgrade' })).toBeTruthy()
    expect(failed).toHaveBeenCalledTimes(2)
    expect(other).toHaveBeenCalledTimes(1)
  })

  it('exports a compatible base after switching item type while tier data is offline', async () => {
    mockLoadedData()
    vi.mocked(loadHeroicGreenSteelTier2Data).mockRejectedValueOnce(new Error('Offline'))
    renderPage()
    const user = userEvent.setup()
    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Critical Chance/)
    await choose(user, 'Green Steel base item', /^Green Steel Great Axe$/)
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toContain('Electric')
    await choose(user, 'Green Steel base item', /^Green Steel Goggles$/)
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(screen.getByRole('button', { name: 'Copy JSON' }))
    expect(browserMocks.copyText).toHaveBeenLastCalledWith(formatHgsJsonBuild({
      ...emptyHgsSelection, selectedBaseItemId: equipment.id
    }))
  })

  it('keeps Desired Spell between the base item and altar grid', async () => {
    mockLoadedData()
    renderPage()

    await screen.findByRole('combobox', { name: 'Green Steel base item' })

    expect(screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)).toEqual([
      'Eldritch Altar of Fecundity',
      'Desired Spell',
      'Altar of Invasion',
      'Altar of Subjugation',
      'Altar of Devastation'
    ])
    const tierGrid = screen.getByTestId('hgs-tier-grid')
    expect(tierGrid.contains(screen.getByRole('heading', { name: 'Altar of Invasion' }))).toBe(true)
    expect(tierGrid.contains(screen.getByRole('heading', { name: 'Altar of Subjugation' }))).toBe(true)
    expect(tierGrid.contains(screen.getByRole('heading', { name: 'Altar of Devastation' }))).toBe(true)
  })

  it('progresses through Tier 2 spells and both Tier 3 modes, invalidates downstream choices, and resets', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    expect(screen.getByText('A crafted sword.')).toBeTruthy()
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Critical Chance \+14%$/)
    expect(await screen.findByRole('combobox', { name: 'Tier 2 upgrade' })).toBeTruthy()
    await choose(user, 'Tier 2 upgrade', /^Electric Spell Critical Chance \+14%$/)
    expect((await screen.findAllByText('Earthgrab')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Caster level 16/).length).toBeGreaterThan(0)

    await user.click(await screen.findByText('Basic'))
    await choose(user, 'Tier 3 Basic upgrade', /^Electric Spell Critical Chance \+14%$/)
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 3 Basic upgrade' }).value).not.toBe('')
    await user.click(screen.getByText('Focused'))
    const focusedInput = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Tier 3 Focused upgrade' })
    expect(focusedInput.value).toBe('')
    await choose(user, 'Tier 3 Focused upgrade', /^Electric Spell Critical Chance \+14%$/)
    expect(screen.getAllByText('compound shard').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Reset build' }))
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Green Steel base item' }).value).toBe('')
    expect(screen.getAllByText('Select a base item first.')).toHaveLength(4)
  })

  it('preserves the full pre-em-dash base-item label while selecting the original base item', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    const baseItemSelector = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Green Steel base item' })
    await user.click(baseItemSelector)

    const visibleOptionLabels = screen.getAllByRole('option').map((optionElement) => optionElement.textContent)
    expect(visibleOptionLabels).toEqual(expect.arrayContaining(['Green Steel Dagger', 'Green Steel Goggles']))
    expect(visibleOptionLabels.join('')).not.toContain('—')
    expect(visibleOptionLabels).not.toContain('Green Steel Dagger — Green Steel Dagger')

    await user.click(screen.getByRole('option', { name: 'Green Steel Dagger' }))

    expect(baseItemSelector.value).toBe('Green Steel Dagger')
    expect(screen.getByText(weapon.description)).toBeTruthy()
  })

  it('uses effect-only labels while retaining the selected option details and bonus type', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Critical Chance \+14%$/)

    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toBe(
      'Electric Spell Critical Chance +14%'
    )
    expect(screen.getByText('Earth')).toBeTruthy()
    expect(screen.getByText('Material')).toBeTruthy()
    expect(screen.getByText('Dominion')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Electric Spell Critical Chance +14%' }))
    expect(screen.getByText('Electric Spell Critical Chance +14% (Equipment)')).toBeTruthy()
  })

  it('does not render empty bonus-type parentheses in selected effect details', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 1 upgrade', /^Acid Resistance \+10%$/)

    await user.click(screen.getByRole('button', { name: 'Acid Resistance +10%' }))
    expect(screen.getAllByText('Acid Resistance +10%').length).toBeGreaterThan(0)
    expect(screen.queryByText('Acid Resistance +10% ()')).toBeNull()
  })

  it('sorts base item and all tier option lists by their visible labels', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('combobox', { name: 'Green Steel base item' }))
    expect(optionLabels()).toEqual([
      'Green Steel Dagger',
      'Green Steel Great Axe',
      'Green Steel Longsword',
      'Green Steel Belt',
      'Green Steel Goggles'
    ])
    await user.click(screen.getByRole('option', { name: 'Green Steel Dagger' }))

    await user.click(await screen.findByRole('combobox', { name: 'Tier 1 upgrade' }))
    expect(optionLabels()).toEqual(tierOptionLabels)
    expect(optionLabels().join(' ')).not.toMatch(/Earth|Material|Dominion/)
    await user.keyboard('{Escape}')

    await user.click(await screen.findByRole('combobox', { name: 'Tier 2 upgrade' }))
    expect(optionLabels()).toEqual(tierOptionLabels)
    await user.keyboard('{Escape}')

    await user.click(screen.getByText('Basic'))
    await user.click(await screen.findByRole('combobox', { name: 'Tier 3 Basic upgrade' }))
    expect(optionLabels()).toEqual(tierOptionLabels)
    await user.keyboard('{Escape}')

    await user.click(screen.getByText('Focused'))
    await user.click(await screen.findByRole('combobox', { name: 'Tier 3 Focused upgrade' }))
    expect(optionLabels()).toEqual(tierOptionLabels)
  })

  it('shows deduplicated, alphabetical desired spells and filters the altars when selected first', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await user.click(await screen.findByRole('combobox', { name: 'Spell' }))
    expect(optionLabels()).toEqual(['Alarm', 'Earthgrab'])
    await user.click(screen.getByRole('option', { name: 'Earthgrab' }))

    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Spell' }).value).toBe('Earthgrab')
    const desiredSpellSection = screen.getByRole('region', { name: 'Desired Spell' })
    expect(within(desiredSpellSection).getByText('Earthgrab', { selector: 'p' })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Altar of Subjugation' })).queryByText('Earthgrab')).toBeNull()
    await user.click(screen.getByRole('combobox', { name: 'Spell' }))
    expect(optionLabels()).toEqual(['Alarm', 'Earthgrab'])
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('combobox', { name: 'Tier 1 upgrade' }))
    expect(optionLabels()).toEqual(['Electric Spell Critical Chance +14%'])
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('combobox', { name: 'Tier 2 upgrade' }))
    expect(optionLabels()).toEqual(['Electric Spell Critical Chance +14%'])
  })

  it('shows selected spell details and a subdued empty state in the Desired Spell section', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await screen.findByRole('combobox', { name: 'Spell' })
    const desiredSpellSection = screen.getByRole('region', { name: 'Desired Spell' })
    expect(within(desiredSpellSection).getByText('Select a spell to view its details.')).toBeTruthy()

    await choose(user, 'Spell', /^Earthgrab$/)
    expect(within(desiredSpellSection).getByText('Earthgrab', { selector: 'p' })).toBeTruthy()
    expect(within(desiredSpellSection).getByText(/Caster level 16/)).toBeTruthy()
    expect(
      within(screen.getByRole('region', { name: 'Altar of Subjugation' })).queryByText(/Caster level 16/)
    ).toBeNull()
  })

  it('reflects the Tier 2 spell in Desired Spell and leaves it empty for a spell-less Tier 2 upgrade', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 2 upgrade', /^Electric Spell Critical Chance \+14%$/)
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Spell' }).value).toBe('Earthgrab')
    expect(
      within(screen.getByRole('region', { name: 'Desired Spell' })).getByText('Earthgrab', { selector: 'p' })
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Reset build' }))
    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 2 upgrade', /^Greater Disruption$/)
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Spell' }).value).toBe('')
  })

  it('keeps reverse-filtered options alphabetical when Tier 3 is selected first', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await user.click(await screen.findByText('Focused'))
    await choose(user, 'Tier 3 Focused upgrade', /^Acid Resistance \+10%$/)

    await user.click(screen.getByRole('combobox', { name: 'Tier 1 upgrade' }))
    expect(optionLabels()).toEqual(['Acid Resistance +10%', 'Electric Spell Critical Chance +14%'])
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('combobox', { name: 'Tier 2 upgrade' }))
    expect(optionLabels()).toEqual(['Acid Resistance +10%', 'Electric Spell Critical Chance +14%'])
  })

  it('preserves a valid selection when another altar recomputes its option list', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Critical Chance \+14%$/)
    await choose(user, 'Tier 2 upgrade', /^Electric Spell Critical Chance \+14%$/)

    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toBe(
      'Electric Spell Critical Chance +14%'
    )
    await user.click(screen.getByRole('combobox', { name: 'Tier 1 upgrade' }))
    expect(optionLabels()).toEqual(['Electric Spell Critical Chance +14%'])
  })

  it('keeps mechanically distinct duplicate effect labels and orders them by ID', () => {
    expect(
      sortHgsSelectOptions([
        { value: '20', label: 'same label' },
        { value: '3', label: 'Same Label' },
        { value: '100', label: 'Another label' }
      ])
    ).toEqual([
      { value: '100', label: 'Another label' },
      { value: '3', label: 'Same Label' },
      { value: '20', label: 'same label' }
    ])
  })

  it('allows Tier 2 to be selected before Tier 1', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 2 upgrade', /^Electric Spell Critical Chance \+14%$/)

    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 2 upgrade' }).value).not.toBe('')
    expect(screen.getByRole('combobox', { name: 'Tier 1 upgrade' })).toBeTruthy()
    expect(screen.getByText('Focused')).toBeTruthy()
  })

  it('allows Tier 3 to be selected before Tier 1 and Tier 2', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await user.click(await screen.findByText('Focused'))
    await choose(user, 'Tier 3 Focused upgrade', /^Electric Spell Critical Chance \+14%$/)

    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 3 Focused upgrade' }).value).not.toBe('')
    expect(screen.getByRole('combobox', { name: 'Tier 1 upgrade' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Tier 2 upgrade' })).toBeTruthy()
  })

  it('renders Build Summary and lazily mounts Ingredients and Crafting Breakdown tools', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()
    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await user.click(screen.getByRole('button', { name: 'Build Summary' }))
    expect(screen.getByRole('complementary', { name: 'Build Summary' })).toBeTruthy()
    expect(screen.getByText('Tier 1 is incomplete.')).toBeTruthy()
    expect(loadHeroicGreenSteelRecipeData).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Ingredients' }))
    expect(await screen.findByText('Large Devil Scales')).toBeTruthy()
    expect(screen.queryByText('Found in:', { exact: false })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Crafting Breakdown' }))
    const breakdown = await screen.findByRole('complementary', { name: 'Crafting Breakdown' })
    expect(within(breakdown).getByText('Eldritch Altar of Fecundity')).toBeTruthy()
    expect(within(breakdown).queryByText('Found in:', { exact: false })).toBeNull()
    expect(within(breakdown).getByText('Recipe 100')).toBeTruthy()
  })

  it('exposes workspace tools as accessible mobile controls', async () => {
    desktopViewport = false
    mockLoadedData()
    renderPage()
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Workspace tools' })).toBeTruthy()
    })
    expect(screen.getByRole('button', { name: 'Ingredients' })).toBeTruthy()
  })

  it('shares, exports, and atomically imports builds through the Sharing panel', async () => {
    mockLoadedData()
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Green Steel base item', /^Green Steel Dagger$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Critical Chance \+14%$/)
    await choose(user, 'Tier 2 upgrade', /^Electric Spell Critical Chance \+14%$/)
    await user.click(await screen.findByText('Basic'))
    await choose(user, 'Tier 3 Basic upgrade', /^Electric Spell Critical Chance \+14%$/)
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    const tools = await screen.findByRole('complementary', { name: 'Sharing' })

    await user.click(within(tools).getByRole('button', { name: 'Copy JSON' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy Permalink' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy Forum' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy Discord' }))
    expect(browserMocks.copyText).toHaveBeenCalledTimes(4)

    const input = within(tools).getByRole('textbox', { name: 'Paste HGS JSON' })
    fireEvent.change(input, { target: { value: '{bad' } })
    await user.click(within(tools).getByRole('button', { name: 'Load Build' }))
    expect(within(tools).getByRole('alert').textContent).toContain('Invalid HGS JSON')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Green Steel base item' }).value).toBe(
      'Green Steel Dagger'
    )

    fireEvent.change(input, {
      target: { value: formatHgsJsonBuild({ ...emptyHgsSelection, selectedBaseItemId: weapon.id }) }
    })
    await user.click(within(tools).getByRole('button', { name: 'Load Build' }))
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Green Steel base item' }).value).toBe(
        'Green Steel Dagger'
      )
    })
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toBe('')
  })
})

it('keeps shared recipe edits on Back and opens the original recipe independently', async () => {
  mockLoadedData()
  const original = '/green-steel?lang=en&build=' + encodeURIComponent(encodeHgsPermalink({ ...emptyHgsSelection, selectedBaseItemId: weapon.id })) + '#recipe'
  const router = createMemoryRouter([
    { path: '/green-steel', element: <HeroicGreenSteelPage /> },
    { path: '/', element: <p>Home</p> }
  ], { initialEntries: [original] })
  render(<MantineProvider env='test'><RouterProvider router={router} /></MantineProvider>)
  const base = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Green Steel base item' }).value
  await waitFor(() => { expect(base()).toBe('Green Steel Dagger') })
  await choose(userEvent.setup(), 'Green Steel base item', /^Green Steel Goggles$/)
  expect(router.state.location.search).toContain('lang=en')
  expect(router.state.location.hash).toBe('#recipe')
  await act(() => router.navigate('/'))
  await act(() => router.navigate(-1))
  await waitFor(() => { expect(base()).toBe('Green Steel Goggles') })
  await act(() => router.navigate(original))
  await waitFor(() => { expect(base()).toBe('Green Steel Dagger') })
})

it('clears a malformed build warning on clean navigation and revalidates on Back', async () => {
  mockLoadedData()
  const router = createMemoryRouter([{ path: '/green-steel', element: <HeroicGreenSteelPage /> }], {
    initialEntries: ['/green-steel?build=corrupt']
  })
  render(<MantineProvider env='test'><RouterProvider router={router} /></MantineProvider>)
  expect(await screen.findByText('Build link could not be loaded')).toBeTruthy()
  await act(() => router.navigate('/green-steel'))
  expect(screen.queryByText('Build link could not be loaded')).toBeNull()
  await act(() => router.navigate(-1))
  expect(await screen.findByText('Build link could not be loaded')).toBeTruthy()
})
