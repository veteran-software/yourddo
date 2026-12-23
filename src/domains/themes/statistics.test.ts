import { afterEach, expect, it, vi } from 'vitest'
import { isStatistics } from './statistics'

const valid = {
  schemaVersion: 1,
  updatedAt: '2026-12-25T16:00:12Z',
  trackingStartedAt: '2026-12-24T12:00:00Z',
  processedThrough: '2026-12-25T16:00:00Z',
  themes: { test: { totalDownloads: 2, releases: { '1': 0, '2': 2 } } }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetModules()
})

it('checks the statistics schema, timestamps and nonnegative integer counts', () => {
  expect(isStatistics(valid)).toBe(true)
  expect(isStatistics({ ...valid, themes: {} })).toBe(true)
  for (const change of [
    { schemaVersion: 2 },
    { updatedAt: 'invalid' },
    { processedThrough: null },
    { trackingStartedAt: undefined },
    { themes: [] },
    { themes: { test: { totalDownloads: 1, releases: [] } } }
  ]) {
    expect(isStatistics({ ...valid, ...change })).toBe(false)
  }
  for (const value of [-1, 0.1, '0', null, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    expect(isStatistics({ ...valid, themes: { test: { totalDownloads: value, releases: {} } } })).toBe(false)
    expect(isStatistics({ ...valid, themes: { test: { totalDownloads: 2, releases: { '1': value } } } })).toBe(false)
  }
})

it.each([403, 404, 500])('silently ignores HTTP %i and shares the failed request', async (status) => {
  const { loadStatistics } = await import('./statistics')
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status }))
  vi.stubGlobal('fetch', fetchMock)
  expect(await loadStatistics()).toBeUndefined()
  expect(await loadStatistics()).toBeUndefined()
  expect(fetchMock).toHaveBeenCalledOnce()
})

it('shares requests for five minutes and preserves valid data on later failures', async () => {
  vi.useFakeTimers()
  const { loadStatistics } = await import('./statistics')
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...valid, schemaVersion: 2 }))
    .mockResolvedValueOnce(Response.json(valid))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('bad json'))
    .mockResolvedValueOnce(Response.json(null))
    .mockResolvedValueOnce(Response.json({ ...valid, updatedAt: '2026-12-25T08:00:00Z', themes: {} }))
  vi.stubGlobal('fetch', request)
  expect(await loadStatistics()).toBeUndefined()
  vi.advanceTimersByTime(300000)
  expect(await Promise.all([loadStatistics(), loadStatistics()])).toEqual([valid, valid])
  expect(request).toHaveBeenCalledWith('/data-cdn/themes/downloads.json', expect.anything())
  vi.advanceTimersByTime(299999)
  expect(await loadStatistics()).toEqual(valid)
  expect(request).toHaveBeenCalledTimes(2)
  for (let i = 0; i < 4; i++) {
    vi.advanceTimersByTime(300000)
    expect(await loadStatistics()).toEqual(valid)
  }
  expect(request).toHaveBeenCalledTimes(6)
})
