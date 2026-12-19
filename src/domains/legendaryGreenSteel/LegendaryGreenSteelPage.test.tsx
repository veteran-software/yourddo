// @vitest-environment jsdom

import { BrowserRouter, createMemoryRouter, RouterProvider } from 'react-router-dom'
import { MantineProvider } from '@mantine/core'
import { IconFileInfo, IconListCheck, IconListDetails, IconShare } from '@tabler/icons-react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadLgsData, parseLgsResources } from './data.ts'
import { devices, files } from './lgsTestData.ts'
import LegendaryGreenSteelPage from './LegendaryGreenSteelPage.tsx'
import { emptyLgsPlan } from './logic'
import { encodeLgsPermalink, formatLgsDiscordMarkdown, resolveLgsBuildView } from './sharing.ts'
import { lgsWorkspaceToolDefinitions } from './workspaceTools.ts'

const browserMocks = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
}))

vi.mock('../../shared/serialization/browser.ts', () => ({
  copyText: browserMocks.copyText,
  downloadTextFile: vi.fn(),
  readTextFile: vi.fn()
}))

vi.mock(import('./data.ts'), async (original) => ({ ...(await original()), loadLgsData: vi.fn() }))

const data = parseLgsResources(files, devices)

const renderPage = () =>
  render(
    <MantineProvider env='test'>
      <BrowserRouter><LegendaryGreenSteelPage /></BrowserRouter>
    </MantineProvider>
  )

const choose = async (user: ReturnType<typeof userEvent.setup>, label: string, optionName: RegExp) => {
  await user.click(await screen.findByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: optionName }))
}

let desktopViewport = true

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: desktopViewport && query.includes('75em'),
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

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  cleanup()
  window.history.replaceState({}, '', '/')
  vi.mocked(loadLgsData).mockReset()
  browserMocks.copyText.mockClear()
  vi.unstubAllGlobals()
  desktopViewport = true
})

describe('LegendaryGreenSteelPage', () => {
  it('opens the recipe example and returns focus to its button after Escape', async () => {
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()
    const trigger = screen.getByRole('button', { name: 'Recipe example' })
    expect(screen.queryByRole('dialog', { name: 'Recipe example' })).toBeNull()
    await user.click(trigger)
    const dialog = within(screen.getByRole('dialog', { name: 'Recipe example' }))
    expect(dialog.getAllByRole('listitem')).toHaveLength(4)
    expect(dialog.getByRole('table', { name: 'Legendary ingredients by size' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Recipe example' })).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('uses WorkspaceLayout tools and presents base-grouped compatible crafting controls', async () => {
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Legendary Green Steel' })
    expect(screen.getByTestId('workspace-layout')).toBeTruthy()
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => button.dataset.testid?.startsWith('workspace-tool-'))
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual(['Build Summary', 'Ingredients', 'Crafting Breakdown', 'Sharing'])
    expect(screen.queryByRole('button', { name: 'Effects & Details' })).toBeNull()

    expect(screen.getByText('Select a base item first.')).toBeTruthy()
    await user.click(screen.getByRole('combobox', { name: 'Legendary Green Steel base item' }))
    expect(await screen.findByText('Weapons')).toBeTruthy()
    expect(screen.getByText('Accessories')).toBeTruthy()
    await user.click(screen.getByRole('option', { name: 'Weapon Base' }))
    expect(screen.getByTestId('lgs-tier-grid')).toBeTruthy()
    await user.click(screen.getByRole('combobox', { name: 'Tier 1 upgrade' }))
    expect(await screen.findByRole('option', { name: /Air · Ethereal · Dominion/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Tier 1 Equipment/ })).toBeNull()
  })

  it('copies every part of a long Discord export within the per-message limit', async () => {
    const catalog = { ...data, baseItems: data.baseItems.map(item => ({
      ...item, discrepancies: Array.from({ length: 45 }, (_, i) => 'Published effect ' + String(i) + ' with a detailed description of this upgrade.')
    })) }
    vi.mocked(loadLgsData).mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderPage()
    await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Discord message' })
    expect(select.options.length).toBeGreaterThan(1)
    for (const option of select.options) {
      await user.selectOptions(select, option)
      await user.click(screen.getByRole('button', { name: /^Copy Discord message/ }))
    }
    const parts = browserMocks.copyText.mock.calls.map(([text]) => text)
    const expected = formatLgsDiscordMarkdown(resolveLgsBuildView({ ...emptyLgsPlan(), baseItemName: 'Weapon Base' }, catalog))
    expect(parts.every(part => part.length > 0 && part.length <= 2000)).toBe(true)
    expect(parts.join('\n').split(/\s+/)).toEqual(expected.split(/\s+/))
  })

  it('only shows the collapsible discrepancy section for tiers with notes', async () => {
    const note = 'Positive Energy Spell Power: stated 37, actual 34.'
    vi.mocked(loadLgsData).mockResolvedValue({
      ...data,
      tier1: data.tier1.map((tier) => ({ ...tier, discrepancies: [note] }))
    })
    const user = userEvent.setup()
    renderPage()
    await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    const section = within(screen.getByRole('region', { name: 'Tier 1' }))
    expect(section.queryByRole('separator')).toBeNull()
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power/)
    const [effects] = section.getAllByRole('list')
    const rule = section.getByRole('separator')
    expect(rule.tagName).toBe('HR')
    expect(effects.nextElementSibling).toBe(rule)
    const area = section.getByLabelText('Known in-game discrepancies')
    expect(rule.nextElementSibling).toBe(area)
    const summary = within(area).getByText('Known in-game discrepancy')
    const details = summary.closest('details')
    expect(details?.open).toBe(false)
    await user.click(summary)
    expect(details?.open).toBe(true)
    expect(within(area).getByText(note)).toBeTruthy()
    await user.click(summary)
    expect(details?.open).toBe(false)
  })

  it('shows gameplay descriptions and omits internal annotations', async () => {
    const note = 'Damage across simultaneous stacks is unverified.'
    const catalog = parseLgsResources(
      {
        ...files,
        weaponBonuses: [{ ...files.weaponBonuses[0], observedFocusPairs: ['air/water', 'internal_key/fire'] }],
        effects: [
          {
            ...files.effects[0],
            displayName: 'Air Fire Bonus',
            description: 'Attacks deal fire damage.\n\nThis effect can stack.',
            unresolved: [note]
          },
          ...files.effects.slice(1)
        ]
      },
      devices
    )
    vi.mocked(loadLgsData).mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderPage()
    await choose(user, 'Bonus Effect', /^Air Fire Bonus$/)
    const panel = within(screen.getByRole('region', { name: 'Bonus Effect' }))
    expect(panel.queryByText(/required focuses/i)).toBeNull()
    expect(panel.getByText('Attacks deal fire damage.').nextElementSibling).toBe(
      panel.getByText('This effect can stack.')
    )
    expect(panel.getByText('Observed focus pairs: Air + Water')).toBeTruthy()
    expect(panel.queryByText('Technical notes')).toBeNull()
    expect(panel.queryByText(note)).toBeNull()
    await choose(user, 'Bonus Effect', /^Dominion$/)
    expect(panel.queryByText('Piece threshold is unverified.')).toBeNull()
  })

  it('supports tier and bonus selection in every order after choosing a base item', async () => {
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()

    const reset = async () => {
      await user.click(screen.getByRole('button', { name: 'Reset plan' }))
      await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    }

    await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    await choose(user, 'Tier 3 upgrade', /^Electric Critical Damage/)
    await choose(user, 'Bonus Effect', /^Air Fire Bonus$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power/)
    await choose(user, 'Tier 2 upgrade', /^Electric Lore/)

    await reset()
    await choose(user, 'Tier 2 upgrade', /^Electric Lore/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power/)
    await choose(user, 'Bonus Effect', /^Air Fire Bonus$/)
    await choose(user, 'Tier 3 upgrade', /^Electric Critical Damage/)

    await reset()
    await choose(user, 'Bonus Effect', /^Air Fire Bonus$/)
    await choose(user, 'Tier 2 upgrade', /^Electric Lore/)
    await choose(user, 'Tier 3 upgrade', /^Electric Critical Damage/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power/)

    await reset()
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power/)
    await choose(user, 'Tier 3 upgrade', /^Electric Critical Damage/)
    await choose(user, 'Tier 2 upgrade', /^Electric Lore/)
    expect(screen.getByText('Weapon bonus: Air Fire Bonus.')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Bonus Effect' }).value).toBe('')
  })

  it('shows ingredients and details through Workspace mobile drawers, then resets selections', async () => {
    desktopViewport = false
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Legendary Green Steel' })
    await user.click(screen.getByRole('combobox', { name: 'Legendary Green Steel base item' }))
    await user.click(screen.getByRole('option', { name: 'Weapon Base' }))
    await user.click(screen.getByRole('combobox', { name: 'Active Augment' }))
    await user.click(screen.getByRole('option', { name: 'Animal Growth' }))

    await user.click(screen.getByRole('button', { name: 'Ingredients' }))
    let dialog = await screen.findByRole('dialog', { name: 'Ingredients' })
    expect(within(dialog).getByText('Weapon Raw')).toBeTruthy()
    expect(within(dialog).getByText('Active Raw')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Build Summary' }))
    dialog = await screen.findByRole('dialog', { name: 'Build Summary' })
    expect(within(dialog).getByText('Animal Growth')).toBeTruthy()
    expect(within(dialog).getByText('Animal spell.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Reset plan' }))
    expect(screen.getByRole('combobox', { name: 'Legendary Green Steel base item' }).getAttribute('value')).toBe('')
    expect(screen.getByRole('combobox', { name: 'Active Augment' }).getAttribute('value')).toBe('')
  })

  it('shows the resolved active spell and its charge and cooldown details', async () => {
    desktopViewport = false
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Legendary Green Steel' })
    await user.click(screen.getByRole('combobox', { name: 'Active Augment' }))
    await user.click(screen.getByRole('option', { name: 'Cometfall' }))
    await user.click(screen.getByRole('button', { name: 'Build Summary' }))

    const dialog = await screen.findByRole('dialog', { name: 'Build Summary' })
    expect(within(dialog).getByText('Cometfall')).toBeTruthy()
    expect(within(dialog).getByText(/Caster level 10 .*Charges 1/)).toBeTruthy()
    expect(within(dialog).queryByText('undefined')).toBeNull()
  })

  it('adds the Heart recipe and cost only for a cleansed accessory', async () => {
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()
    await choose(user, 'Legendary Green Steel base item', /^Accessory Base$/)
    const heart = screen.getByRole('checkbox', { name: "Cleanse with Immortal's Heart" })
    await user.click(screen.getByRole('button', { name: 'Ingredients' }))
    expect(screen.queryByText('Codex Rune')).toBeNull()
    await user.click(heart)
    const ingredients = screen.getByRole('complementary', { name: 'Ingredients' })
    expect(within(ingredients).getByText('Codex Rune')).toBeTruthy()
    expect(within(ingredients).getByText('×2,500')).toBeTruthy()
    await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    expect(screen.queryByRole('checkbox', { name: /Cleanse/ })).toBeNull()
    expect(within(ingredients).queryByText('Codex Rune')).toBeNull()
  })

  it('matches HGS tool IDs, order, and icon components without inspecting SVG markup', () => {
    expect(lgsWorkspaceToolDefinitions.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: 'sharing', label: 'Sharing' },
      { id: 'summary', label: 'Build Summary' },
      { id: 'ingredients', label: 'Ingredients' },
      { id: 'breakdown', label: 'Crafting Breakdown' }
    ])
    expect(lgsWorkspaceToolDefinitions.map(({ Icon }) => Icon)).toEqual([
      IconShare,
      IconFileInfo,
      IconListCheck,
      IconListDetails
    ])
  })

  it('shows stage recipes separately from aggregated ingredients and round trips a complete plan through Sharing', async () => {
    vi.mocked(loadLgsData).mockResolvedValue(data)
    const user = userEvent.setup()
    renderPage()

    await choose(user, 'Legendary Green Steel base item', /^Weapon Base$/)
    await choose(user, 'Tier 1 upgrade', /^Electric Spell Power \+139/)
    await choose(user, 'Tier 2 upgrade', /^Electric Lore \+29/)
    await choose(user, 'Tier 3 upgrade', /^Electric Critical Damage \+6/)
    await choose(user, 'Bonus Effect', /^Air Fire Bonus$/)
    await choose(user, 'Active Augment', /^Animal Growth$/)

    await user.click(screen.getByRole('button', { name: 'Crafting Breakdown' }))
    const breakdown = await screen.findByRole('complementary', { name: 'Crafting Breakdown' })
    for (const name of ['Weapon Base', 'Tier 1 Weapon', 'Tier 2 Weapon', 'Tier 3 Weapon Air Fire', 'Animal Growth']) {
      expect(within(breakdown).getAllByText(name).length).toBeGreaterThan(0)
    }
    const componentRow = within(breakdown).getAllByText('Weapon Component')[0].closest('li')
    if (!componentRow) throw new Error('Expected component row')
    expect(within(componentRow).getByText('×1')).toBeTruthy()
    const recipe = within(breakdown).getAllByLabelText('Recipe for Weapon Component')[0]
    await user.click(recipe)
    const expanded = recipe.closest('details')
    if (!expanded?.open) throw new Error('Expected component recipe')
    expect(await within(expanded).findByText('Component Raw ×2')).toBeTruthy()
    expect(within(breakdown).queryByText('Farming locations')).toBeNull()
    expect(within(breakdown).queryByText("Immortal's Heart")).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Ingredients' }))
    const ingredients = await screen.findByRole('complementary', { name: 'Ingredients' })
    expect(within(ingredients).queryByText('Found in:', { exact: false })).toBeNull()
    expect(within(ingredients).getByText('Component Raw')).toBeTruthy()
    expect(within(ingredients).queryByText('Tier 1 Weapon')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    const tools = await screen.findByRole('complementary', { name: 'Sharing' })
    expect(
      within(tools)
        .getAllByRole('button')
        .map((button) => button.textContent?.trim())
        .filter((label) => label?.startsWith('Copy ') || label === 'Download JSON' || label === 'Load Build')
    ).toEqual(['Copy Permalink', 'Copy Discord', 'Copy Forum', 'Copy JSON', 'Download JSON', 'Load Build'])
    await user.click(within(tools).getByRole('button', { name: 'Copy Permalink' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy Discord' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy Forum' }))
    await user.click(within(tools).getByRole('button', { name: 'Copy JSON' }))
    await waitFor(() => {
      expect(browserMocks.copyText).toHaveBeenCalledTimes(4)
    })
    expect(browserMocks.copyText.mock.calls[0]?.[0]).toContain('/legendary-green-steel?build=')
    expect(browserMocks.copyText.mock.calls[1]?.[0]).toContain('**Legendary Green Steel**')
    expect(browserMocks.copyText.mock.calls[2]?.[0]).toContain('[b]Legendary Green Steel[/b]')
    const exported = browserMocks.copyText.mock.calls[3]?.[0]
    expect(exported).toContain('"schema": "yourddo-lgs"')
    if (typeof exported !== 'string') throw new Error('Expected LGS JSON export')

    await user.click(screen.getByRole('button', { name: 'Reset plan' }))
    const input = within(tools).getByRole('textbox', { name: 'Paste LGS JSON' })
    fireEvent.change(input, { target: { value: exported } })
    await user.click(within(tools).getByRole('button', { name: 'Load Build' }))
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Legendary Green Steel base item' }).value).toBe(
        'Weapon Base'
      )
    })
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toBe(
      'Electric Spell Power +139 (Equipment) · Air · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 2 upgrade' }).value).toBe(
      'Electric Lore +29 (Equipment) · Air · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 3 upgrade' }).value).toBe(
      'Electric Critical Damage +6 · Air / Fire · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Bonus Effect' }).value).toBe('Air Fire Bonus')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Active Augment' }).value).toBe('Animal Growth')
  })

  it('restores a complete permalink after loading data and leaves stale links isolated from the catalog', async () => {
    const complete = {
      baseItemName: 'Weapon Base',
      tier1Name: 'Tier 1 Weapon',
      tier2Name: 'Tier 2 Weapon',
      tier3Name: 'Tier 3 Weapon Air Fire',
      bonusEffectName: 'Air Fire Bonus',
      activeAugmentName: 'Legendary Green Steel Augment: Animal Growth'
    }
    vi.mocked(loadLgsData).mockResolvedValue(data)
    window.history.replaceState(
      {},
      '',
      `/legendary-green-steel?build=${encodeURIComponent(encodeLgsPermalink(complete))}`
    )
    const valid = renderPage()

    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Legendary Green Steel base item' }).value).toBe(
        'Weapon Base'
      )
    })
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 1 upgrade' }).value).toBe(
      'Electric Spell Power +139 (Equipment) · Air · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 2 upgrade' }).value).toBe(
      'Electric Lore +29 (Equipment) · Air · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Tier 3 upgrade' }).value).toBe(
      'Electric Critical Damage +6 · Air / Fire · Ethereal · Dominion'
    )
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Bonus Effect' }).value).toBe('Air Fire Bonus')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Active Augment' }).value).toBe('Animal Growth')

    valid.unmount()
    const stale = { ...complete, activeAugmentName: 'Removed active augment' }
    window.history.replaceState({}, '', `/legendary-green-steel?build=${encodeURIComponent(encodeLgsPermalink(stale))}`)
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('Build link could not be loaded')
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Legendary Green Steel base item' }).value).toBe('')
  })
})

it('keeps shared recipe edits on Back and opens the original recipe independently', async () => {
  vi.mocked(loadLgsData).mockResolvedValue(data)
  const original = '/legendary-green-steel?lang=en&build=' + encodeURIComponent(encodeLgsPermalink({ ...emptyLgsPlan(), baseItemName: 'Weapon Base' })) + '#recipe'
  const router = createMemoryRouter([
    { path: '/legendary-green-steel', element: <LegendaryGreenSteelPage /> },
    { path: '/', element: <p>Home</p> }
  ], { initialEntries: [original] })
  render(<MantineProvider env='test'><RouterProvider router={router} /></MantineProvider>)
  const base = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Legendary Green Steel base item' }).value
  await waitFor(() => { expect(base()).toBe('Weapon Base') })
  await choose(userEvent.setup(), 'Legendary Green Steel base item', /^Accessory Base$/)
  expect(router.state.location.search).toContain('lang=en')
  expect(router.state.location.hash).toBe('#recipe')
  await act(() => router.navigate('/'))
  await act(() => router.navigate(-1))
  await waitFor(() => { expect(base()).toBe('Accessory Base') })
  await act(() => router.navigate(original))
  await waitFor(() => { expect(base()).toBe('Weapon Base') })
})

it('clears a malformed build warning on clean navigation and revalidates on Back', async () => {
  vi.mocked(loadLgsData).mockResolvedValue(data)
  const router = createMemoryRouter([{ path: '/legendary-green-steel', element: <LegendaryGreenSteelPage /> }], {
    initialEntries: ['/legendary-green-steel?build=corrupt']
  })
  render(<MantineProvider env='test'><RouterProvider router={router} /></MantineProvider>)
  expect(await screen.findByText('Build link could not be loaded')).toBeTruthy()
  await act(() => router.navigate('/legendary-green-steel'))
  expect(screen.queryByText('Build link could not be loaded')).toBeNull()
  await act(() => router.navigate(-1))
  expect(await screen.findByText('Build link could not be loaded')).toBeTruthy()
})
