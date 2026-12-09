// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TrackerLayout from './TrackerLayout'

interface LayoutProps {
  description?: ReactNode
  summary?: ReactNode
  controls?: ReactNode
  actions?: ReactNode
  guide?: ReactNode
  children?: ReactNode
}

const renderLayout = ({ children = <div>Main content</div>, ...props }: LayoutProps = {}) =>
  render(
    <MantineProvider env='test'>
      <main>
        <TrackerLayout title='Tracker title' {...props}>
          {children}
        </TrackerLayout>
      </main>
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
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TrackerLayout', () => {
  it('renders the title as the primary page heading', () => {
    renderLayout()

    expect(screen.getByRole('heading', { level: 1, name: 'Tracker title' })).toBeTruthy()
  })

  it('renders tracker content inside the single main landmark supplied by the app shell', () => {
    renderLayout()

    const main = screen.getByRole('main')
    expect(main.textContent).toContain('Main content')
  })

  it('renders optional description content', () => {
    renderLayout({ description: <span>Description content</span> })

    expect(screen.getByText('Description content')).toBeTruthy()
  })

  it('renders optional summary content', () => {
    renderLayout({ summary: <div>Summary content</div> })

    expect(screen.getByText('Summary content')).toBeTruthy()
  })

  it('renders optional controls content', () => {
    renderLayout({ controls: <label>Controls content</label> })

    expect(screen.getByText('Controls content')).toBeTruthy()
  })

  it('renders optional actions content', () => {
    renderLayout({ actions: <button type='button'>Actions content</button> })

    expect(screen.getByRole('button', { name: 'Actions content' })).toBeTruthy()
  })

  it('opens the guide and restores focus after Escape', async () => {
    const user = userEvent.setup()
    renderLayout({ guide: <p>Find an item</p> })
    const trigger = screen.getByRole('button', { name: 'Help' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Tracker title help' })
    expect(within(dialog).getByText('Find an item')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('renders every optional section together', () => {
    renderLayout({
      description: <span>Description content</span>,
      summary: <div>Summary content</div>,
      controls: <div>Controls content</div>,
      actions: <button type='button'>Actions content</button>
    })

    expect(screen.getByText('Description content')).toBeTruthy()
    expect(screen.getByText('Summary content')).toBeTruthy()
    expect(screen.getByText('Controls content')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Actions content' })).toBeTruthy()
  })

  it('does not render empty containers for omitted optional sections', () => {
    const { container } = renderLayout()
    const header = container.querySelector('header')

    expect(header).not.toBeNull()
    expect(header?.querySelectorAll('div:empty')).toHaveLength(0)
  })

  it('renders supplied prop content exactly once', () => {
    renderLayout({
      description: <span>Description content</span>,
      summary: <div>Summary content</div>,
      controls: <div>Controls content</div>,
      actions: <button type='button'>Actions content</button>,
      children: <div>Main content</div>
    })

    for (const content of [
      'Description content',
      'Summary content',
      'Controls content',
      'Actions content',
      'Main content'
    ]) {
      expect(screen.getAllByText(content)).toHaveLength(1)
    }
  })
})
