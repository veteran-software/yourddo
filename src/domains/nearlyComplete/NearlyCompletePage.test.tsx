// @vitest-environment jsdom

import { CraftingSession } from '../../shared/layout/craftingSession'
import { MantineProvider } from '@mantine/core'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadNearlyCompleteItems, type NearlyCompleteItem } from './data.ts'
import NearlyCompletePage from './NearlyCompletePage.tsx'
import { loadNearlyCompleteRecipes, type NearlyCompleteRecipe } from './recipes.ts'

vi.mock('./data.ts', async (importOriginal) => {
  const data = await importOriginal<typeof import('./data.ts')>()

  return {
    ...data,
    loadNearlyCompleteItems: vi.fn()
  }
})

vi.mock('./recipes.ts', async (importOriginal) => {
  const recipes = await importOriginal<typeof import('./recipes.ts')>()

  return {
    ...recipes,
    loadNearlyCompleteRecipes: vi.fn()
  }
})

const recipes: NearlyCompleteRecipe[] = [
  {
    name: 'Strength +6',
    quantity: 1,
    craftedIn: 'Duergar Completion Forge',
    effectsAdded: [{ name: 'Strength', modifier: '6', bonus: 'Exceptional' }],
    effectsRemoved: [{ name: 'Nearly Complete: Ability Score' }],
    requirements: [
      { name: 'Heroic Item with Nearly Complete: Ability Score', quantity: 1, requirements: [] },
      { name: 'Abyssal Gem', quantity: 25, requirements: [] }
    ]
  },
  {
    name: 'Strength Skills +6',
    quantity: 1,
    craftedIn: 'Duergar Completion Forge',
    effectsAdded: [{ name: 'Skill: Jump', modifier: '6', bonus: 'Exceptional' }],
    effectsRemoved: [{ name: 'Nearly Complete: Skill' }],
    requirements: [
      { name: 'Heroic Item with Nearly Complete: Skill', quantity: 1, requirements: [] },
      { name: 'Abyssal Gem', quantity: 25, requirements: [] }
    ]
  },
  {
    name: 'Strength +15',
    quantity: 1,
    craftedIn: 'Duergar Completion Forge',
    effectsAdded: [{ name: 'Strength', modifier: '15', bonus: 'Exceptional' }],
    effectsRemoved: [{ name: 'Nearly Complete: Ability Score' }],
    requirements: [
      { name: 'Legendary Item with Nearly Complete: Ability Score', quantity: 1, requirements: [] },
      { name: 'Abyssal Gem', quantity: 25, requirements: [] }
    ]
  }
]

const item = (name: string, property = 'Ability Score'): NearlyCompleteItem => ({
  pageTitle: name,
  name,
  type: 'Necklace',
  minLevel: '11',
  enchantments: [{ name: `Nearly Complete: ${property}` }]
})

const renderPage = () =>
  render(
    <MantineProvider env='test'>
      <NearlyCompletePage />
    </MantineProvider>
  )

const selectOption = async (user: ReturnType<typeof userEvent.setup>, label: string, option: string) => {
  await user.click(await screen.findByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: option }))
}

beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn()
  })

  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: false,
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
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})

beforeEach(() => {
  vi.mocked(loadNearlyCompleteRecipes).mockResolvedValue(recipes)
})

afterEach(() => {
  cleanup()
  vi.mocked(loadNearlyCompleteItems).mockReset()
  vi.mocked(loadNearlyCompleteRecipes).mockReset()
})

afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  vi.unstubAllGlobals()
})

describe('NearlyCompletePage', () => {
  it('opens the forge recipe while data loads and restores focus on dismissal', async () => {
    vi.mocked(loadNearlyCompleteItems).mockReturnValue(new Promise(() => undefined))
    vi.mocked(loadNearlyCompleteRecipes).mockReturnValue(new Promise(() => undefined))
    const user = userEvent.setup()
    renderPage()
    const trigger = screen.getByRole('button', { name: 'Recipe example' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(trigger)
    const dialog = within(screen.getByRole('dialog', { name: 'Recipe example' }))
    expect(
      dialog.getByRole('heading', { name: 'Complete a Legendary Flamewhip Belt with Evocation Focus +13' })
    ).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('keeps the page controls visible while eligible items load', async () => {
    let resolveItems: (items: NearlyCompleteItem[]) => void = () => undefined
    vi.mocked(loadNearlyCompleteItems).mockReturnValue(
      new Promise((resolve) => {
        resolveItems = resolve
      })
    )

    renderPage()

    expect(screen.getByRole('heading', { name: 'Nearly Complete' })).toBeTruthy()
    expect(await screen.findByRole('combobox', { name: 'Completed Property' })).toBeTruthy()
    expect(await screen.findByText('Loading eligible items…')).toBeTruthy()

    await act(async () => {
      resolveItems([item('Astral Spore Pendant')])
      await Promise.resolve()
    })

    expect(await screen.findByText(/Astral Spore Pendant.*ML 11/)).toBeTruthy()
  })

  it('shows a recipe loading state before rendering the controls', async () => {
    let resolveRecipes: (value: NearlyCompleteRecipe[]) => void = () => undefined
    vi.mocked(loadNearlyCompleteRecipes).mockReturnValue(
      new Promise((resolve) => {
        resolveRecipes = resolve
      })
    )
    vi.mocked(loadNearlyCompleteItems).mockResolvedValue([])

    renderPage()

    expect(screen.getByText('Loading recipes…')).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Completed Property' })).toBeNull()

    await act(async () => {
      resolveRecipes(recipes)
      await Promise.resolve()
    })

    expect(await screen.findByRole('combobox', { name: 'Completed Property' })).toBeTruthy()
  })

  it('shows a friendly recipe failure and recovers on retry', async () => {
    const cause = new Error('Manual payload request failed: 503 Unavailable')
    vi.mocked(loadNearlyCompleteRecipes).mockRejectedValueOnce(cause).mockResolvedValueOnce(recipes)
    vi.mocked(loadNearlyCompleteItems).mockResolvedValue([])

    renderPage()

    expect(await screen.findByText('Recipes are unavailable')).toBeTruthy()
    expect(screen.getByText(cause.message)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('combobox', { name: 'Completed Property' })).toBeTruthy()
    expect(screen.queryByText('Recipes are unavailable')).toBeNull()
  })

  it.each(['Manifest request failed: 503 Unavailable', 'Dataset request failed: 503 Unavailable'])(
    'shows a friendly failure for %s and recovers on retry',
    async (message) => {
      const cause = new Error(message)
      cause.stack = 'private stack trace'
      vi.mocked(loadNearlyCompleteItems)
        .mockRejectedValueOnce(cause)
        .mockResolvedValueOnce([item('Retry Pendant')])

      renderPage()

      expect(await screen.findByText('Eligible items are unavailable')).toBeTruthy()
      expect(screen.getByText(/Check your connection and try again/)).toBeTruthy()
      expect(screen.getByText(message)).toBeTruthy()
      expect(screen.queryByText('private stack trace')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(await screen.findByText(/Retry Pendant/)).toBeTruthy()
      expect(screen.queryByText('Eligible items are unavailable')).toBeNull()
    }
  )

  it('explains the incomplete selection and shows the selected recipe', async () => {
    const user = userEvent.setup()
    vi.mocked(loadNearlyCompleteItems).mockResolvedValue([item('Recipe Pendant')])

    renderPage()

    expect(await screen.findByText(/Recipe Pendant/)).toBeTruthy()
    expect(screen.getByText(/Select a Completed Property above/)).toBeTruthy()

    const completedProperty = screen.getByRole('combobox', { name: 'Completed Property' })
    completedProperty.focus()
    await user.keyboard('Strength +6')
    await user.keyboard('{ArrowDown}{Enter}')

    expect(screen.getByRole('heading', { name: 'Strength +6' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Recipe Requirements' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Resulting Effects' })).toBeTruthy()
  })

  it('distinguishes a loaded dataset with no matching item from a request failure', async () => {
    vi.mocked(loadNearlyCompleteItems).mockResolvedValue([item('Skill Pendant', 'Skill')])

    renderPage()

    expect(await screen.findByText('No eligible items found')).toBeTruthy()
    expect(screen.getByText(/does not contain a Heroic item with Nearly Complete: Ability Score/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('keeps a completed selection after a failed request is retried', async () => {
    const user = userEvent.setup()
    vi.mocked(loadNearlyCompleteItems)
      .mockRejectedValueOnce(new Error('Dataset request failed'))
      .mockResolvedValueOnce([item('Recovered Pendant')])

    renderPage()

    expect(await screen.findByText('Eligible items are unavailable')).toBeTruthy()
    await selectOption(user, 'Completed Property', 'Strength +6')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText(/Recovered Pendant/)).toBeTruthy()
    })
    expect(screen.getByRole('heading', { name: 'Strength +6' })).toBeTruthy()
  })

  it('renders requirements and effects from a loaded recipe', async () => {
    const user = userEvent.setup()
    vi.mocked(loadNearlyCompleteItems).mockResolvedValue([])

    renderPage()

    await selectOption(user, 'Completed Property', 'Strength +6')

    expect(screen.getByRole('heading', { name: 'Strength +6' })).toBeTruthy()
    expect(screen.getByText('Crafted in: Duergar Completion Forge')).toBeTruthy()
    expect(screen.getByText('Heroic Item with Nearly Complete: Ability Score')).toBeTruthy()
    expect(screen.getByText('Abyssal Gem')).toBeTruthy()
    expect(screen.getByText('Strength')).toBeTruthy()
    expect(screen.getByText('+6')).toBeTruthy()
    expect(screen.getByText('Exceptional')).toBeTruthy()
  })
})

it('resumes the selected tier and completed property when returning in the same workspace', async () => {
  vi.mocked(loadNearlyCompleteItems).mockResolvedValue([])
  const user = userEvent.setup()
  const session = {}
  const open = () =>
    render(
      <MantineProvider env='test'>
        <CraftingSession.Provider value={session}>
          <NearlyCompletePage />
        </CraftingSession.Provider>
      </MantineProvider>
    )
  const page = open()
  await selectOption(user, 'Item Tier', 'Legendary')
  await selectOption(user, 'Completed Property', 'Strength +15')
  page.unmount()
  open()
  expect(await screen.findByRole('heading', { name: 'Strength +15' })).toBeTruthy()
  expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Item Tier' }).value).toBe('Legendary')
})
