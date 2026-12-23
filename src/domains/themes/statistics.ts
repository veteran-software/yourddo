import { cdnBaseUrl, fetchResponse, parseJson } from '../../shared/data/cdn'

export interface ThemeDownloadCounts {
  totalDownloads: number
  releases: Record<string, number>
}

export interface ThemeDownloadStatistics {
  schemaVersion: 1
  updatedAt: string
  trackingStartedAt: string
  processedThrough: string
  themes: Record<string, ThemeDownloadCounts>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function timestamp(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
    Number.isFinite(Date.parse(value))
  )
}

export function isStatistics(value: unknown): value is ThemeDownloadStatistics {
  return (
    record(value) &&
    value.schemaVersion === 1 &&
    timestamp(value.updatedAt) &&
    timestamp(value.trackingStartedAt) &&
    timestamp(value.processedThrough) &&
    record(value.themes) &&
    Object.values(value.themes).every(
      (theme) =>
        record(theme) &&
        count(theme.totalDownloads) &&
        record(theme.releases) &&
        Object.values(theme.releases).every(count)
    )
  )
}

let cached: ThemeDownloadStatistics | undefined
let request: Promise<ThemeDownloadStatistics | undefined> | undefined
let refreshAfter = 0

export function cachedStatistics() {
  return cached
}

async function refreshStatistics() {
  try {
    const response = await fetchResponse(cdnBaseUrl + '/themes/downloads.json', 'Theme statistics', {
      signal: AbortSignal.timeout(10000)
    })
    const value = await parseJson(response, 'theme statistics')
    if (isStatistics(value) && (!cached || Date.parse(value.updatedAt) >= Date.parse(cached.updatedAt))) cached = value
  } catch {
    // The statistics object may not exist yet. Keep the last valid counts.
  }
  return cached
}

export function loadStatistics() {
  if (!request || Date.now() >= refreshAfter) {
    refreshAfter = Date.now() + 5 * 60 * 1000
    request = refreshStatistics()
  }
  return request
}
