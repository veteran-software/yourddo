// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { pageRoutes } from '../../app/routePages'
import { parseCatalog } from './catalog'
import ThemesPage from './ThemesPage'
import * as statistics from './statistics'

const old = {
  version: '1',
  releasedAt: '2025-12-31',
  sizeBytes: 500,
  download: 'test/1/old.zip',
  sha256: 'a'.repeat(64)
}
const current = {
  ...old,
  version: '2',
  releasedAt: '2026-01-01',
  sizeBytes: 2500000,
  download: 'test/2/new.zip',
  previews: ['test/2/main.webp', 'test/2/other.png'],
  changelog: ['New icons']
}
const theme = {
  slug: 'test',
  name: 'Brass',
  author: 'Smith',
  description: 'Warm colors',
  latestVersion: '2',
  releases: [old, current]
}
const catalog = { schemaVersion: 1, themes: [theme] }

it('resolves the declared version even when an older version has a later date', () => {
  const [parsed] = parseCatalog({ ...catalog, themes: [{ ...theme, latestVersion: '1' }] })
  expect(parsed.latest.download).toBe('/data-cdn/themes/test/1/old.zip')
  expect(parsed.latest.previews).toEqual([])
  expect(parsed.latest.changelog).toEqual([])
  expect(parsed.releases[0].previews[1]).toBe('/data-cdn/themes/test/2/other.png')
})

it('rejects invalid catalogs, ambiguous versions and unsafe assets', () => {
  expect(() => parseCatalog({ ...catalog, schemaVersion: 2 })).toThrow(/Unsupported/)
  expect(() => parseCatalog({ ...catalog, themes: [{ ...theme, releases: [old] }] })).toThrow(/missing/)
  for (const change of [
    { download: '../other.zip' },
    { download: '//host/file.zip' },
    { download: '%2e%2e/file.zip' },
    { previews: ['https://host/p.png'] },
    { previews: ['bad.svg'] },
    { sha256: 'bad' },
    { releasedAt: '2026-02-30' },
    { sizeBytes: -1 },
    { changelog: [false] },
    { version: '1' }
  ]) {
    expect(() =>
      parseCatalog({ ...catalog, themes: [{ ...theme, releases: [old, { ...current, ...change }] }] })
    ).toThrow()
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function show(path = '/themes', data: unknown = catalog, stats?: statistics.ThemeDownloadStatistics) {
  vi.spyOn(statistics, 'loadStatistics').mockResolvedValue(stats)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const fetchMock = vi.fn().mockResolvedValue(Response.json(data))
  vi.stubGlobal('fetch', fetchMock)
  render(
    <MantineProvider env='test'>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {pageRoutes
            .filter((r) => r.path.startsWith('/themes'))
            .map((r) => (
              <Route key={r.path} path={r.path} element={<ThemesPage />} />
            ))}
        </Routes>
      </MemoryRouter>
    </MantineProvider>
  )
  return fetchMock
}

it('shows only the primary preview and latest ZIP, then links to release history', async () => {
  const user = userEvent.setup()
  const fetchMock = show()
  expect((await screen.findByRole('img')).getAttribute('src')).toBe('/data-cdn/themes/test/2/main.webp')
  expect(fetchMock).toHaveBeenCalledWith(
    '/data-cdn/themes/manifest.json',
    expect.objectContaining({ cache: 'no-cache' })
  )
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('link', { name: /Download.*2.5 MB/ }).getAttribute('href')).toBe(
    '/data-cdn/themes/test/2/new.zip'
  )
  const structuredData = () => document.querySelector('#structured-data')?.textContent ?? ''
  expect(structuredData()).toContain('"@type":"CollectionPage"')
  await waitFor(() => {
    expect(structuredData()).toContain('"@type":"ItemList"')
  })
  expect(structuredData()).toContain('https://yourddo.com/themes/test')
  await user.click(screen.getByText('View Details'))
  await user.click(await screen.findByText(/Release history/))
  await waitFor(() => {
    expect(document.title).toBe('Brass – DDO UI Skin | YourDDO')
  })
  expect(document.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe('https://yourddo.com/themes/test')
  expect(document.querySelector('meta[name=description]')?.getAttribute('content')).toContain('Smith')
  for (const type of ['BreadcrumbList', 'CreativeWork', 'DataDownload', 'ImageObject']) {
    expect(structuredData()).toContain(`"@type":"${type}"`)
  }
  expect(structuredData()).toContain('"contentUrl":"/data-cdn/themes/test/2/new.zip"')
  expect(document.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
    '/data-cdn/themes/test/2/main.webp'
  )
  expect(document.querySelector('meta[property="og:image:width"]')).toBeNull()
  expect(screen.getByText('New icons')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Download.*500 B/ }).getAttribute('href')).toBe(
    '/data-cdn/themes/test/1/old.zip'
  )
  expect(screen.getAllByText(old.sha256)).toHaveLength(2)
})

it('filters by author and sorts by release date', async () => {
  const user = userEvent.setup()
  show('/themes', {
    ...catalog,
    themes: [theme, { ...theme, slug: 'ash', name: 'Ash', author: 'Oak', latestVersion: '1' }]
  })
  await screen.findByText('Ash')
  const first = () => screen.getAllByRole('heading', { level: 2 })[0].textContent
  expect(first()).toBe('Ash')
  await user.selectOptions(screen.getByRole('combobox'), 'Recently updated')
  expect(first()).toBe('Brass')
  await user.type(screen.getByRole('textbox'), 'oak')
  expect(screen.queryByText('Brass')).toBeNull()
  expect(screen.getByText('No preview available')).toBeTruthy()
})

it('uses the site sharing image for a theme without previews', async () => {
  show('/themes/test', { ...catalog, themes: [{ ...theme, latestVersion: '1' }] })
  await screen.findByText('No preview available')
  await waitFor(() => {
    expect(document.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(
      'https://yourddo.com/social-preview.png'
    )
  })
  expect(document.querySelector('meta[property="og:image:width"]')?.getAttribute('content')).toBe('1200')
})

it('handles an unknown slug', async () => {
  show('/themes/missing')
  expect(await screen.findByText('Theme not found')).toBeTruthy()
  await waitFor(() => {
    expect(document.querySelector('meta[name=robots]')?.getAttribute('content')).toContain('noindex')
  })
  expect(document.querySelector('link[rel=canonical]')).toBeNull()
})
it('distinguishes an empty catalog', async () => {
  show('/themes', { ...catalog, themes: [] })
  expect(await screen.findByText(/No UI themes/)).toBeTruthy()
})
it('retries after invalid data and network failures', async () => {
  const user = userEvent.setup()
  const request = show('/themes', null)
  request.mockRejectedValueOnce(new Error('offline'))
  await user.click(await screen.findByText('Try again'))
  expect(await screen.findByText(/request failed/)).toBeTruthy()
  request.mockResolvedValueOnce(Response.json(catalog))
  await user.click(screen.getByText('Try again'))
  expect(await screen.findByText('Brass')).toBeTruthy()
})

const stats: statistics.ThemeDownloadStatistics = {
  schemaVersion: 1,
  updatedAt: '2026-12-25T16:00:12Z',
  trackingStartedAt: '2026-12-24T12:00:00Z',
  processedThrough: '2026-12-25T16:00:00Z',
  themes: {
    test: { totalDownloads: 1247, releases: { '1': 1, '2': 1246 } },
    ash: { totalDownloads: 0, releases: { '1': 0 } },
    gold: { totalDownloads: 1247, releases: {} }
  }
}

it('matches lifetime counts by slug and release counts by exact version', async () => {
  const user = userEvent.setup()
  show('/themes', catalog, stats)
  const total = (1247).toLocaleString() + ' downloads'
  expect(await screen.findByText(total)).toBeTruthy()
  expect(screen.queryByText(/Tracking since/)).toBeNull()
  await user.click(screen.getByText('View Details'))
  expect(await screen.findByText(total + ' across all releases')).toBeTruthy()
  expect(screen.getByText(/Tracking since.*Stats updated/)).toBeTruthy()
  expect(screen.getByText((1246).toLocaleString() + ' downloads for v2')).toBeTruthy()
  await user.click(screen.getByText(/Release history/))
  expect(screen.getByText('1 download')).toBeTruthy()
  expect(screen.getByText((1246).toLocaleString() + ' downloads')).toBeTruthy()
})

it('shows confirmed zero only once for a single release', async () => {
  show('/themes/ash', { ...catalog, themes: [{ ...theme, slug: 'ash', latestVersion: '1', releases: [old] }] }, stats)
  expect(await screen.findByText('0 downloads')).toBeTruthy()
  expect(screen.queryByText(/downloads for v/)).toBeNull()
})

it('sorts by downloads then name, keeping missing counts behind zero', async () => {
  const user = userEvent.setup()
  show(
    '/themes',
    {
      ...catalog,
      themes: [
        { ...theme, slug: 'gold', name: 'Gold' },
        { ...theme, slug: 'absent', name: 'Amber' },
        { ...theme, slug: 'ash', name: 'Ash' },
        theme
      ]
    },
    stats
  )
  await user.selectOptions(await screen.findByRole('combobox'), 'Most Downloaded')
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Brass',
    'Gold',
    'Ash',
    'Amber'
  ])
  expect(screen.getAllByText('0 downloads')).toHaveLength(1)
  expect(screen.getAllByText(/ downloads$/)).toHaveLength(3)
})

it('omits statistics for an unmatched theme without affecting downloads', async () => {
  show('/themes/new', { ...catalog, themes: [{ ...theme, slug: 'new' }] }, stats)
  await screen.findByText('Brass')
  expect(Array.from(document.querySelectorAll('a[download]'), (link) => link.getAttribute('href'))).toEqual([
    '/data-cdn/themes/test/2/new.zip',
    '/data-cdn/themes/test/2/new.zip',
    '/data-cdn/themes/test/1/old.zip'
  ])
  expect(screen.queryByText(/downloads|Tracking since/)).toBeNull()
})

it('omits unknown versions instead of substituting the total', async () => {
  show('/themes/gold', { ...catalog, themes: [{ ...theme, slug: 'gold' }] }, stats)
  await screen.findByText(/across all releases/)
  expect(screen.getAllByText(/downloads/)).toHaveLength(1)
})
