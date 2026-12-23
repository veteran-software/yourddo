import { cdnBaseUrl, fetchResponse, parseJson } from '../../shared/data/cdn.ts'

const base = `${cdnBaseUrl}/themes/`
const invalid = 'The theme catalog contains invalid data.'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(invalid)
  return value as Record<string, unknown>
}

function field(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(invalid)
  return value.trim()
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error(invalid)
  return value
}

function asset(value: unknown, extension: RegExp) {
  const path = field(value)
  if (!extension.test(path) || !path.split('/').every((part) => /^[\w-][\w. -]*$/.test(part))) throw new Error(invalid)
  return base + path.split('/').map(encodeURIComponent).join('/')
}

function parseRelease(value: unknown) {
  const { version, releasedAt, download, sizeBytes, sha256, previews = [], changelog = [] } = record(value)
  const date = field(releasedAt)
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    typeof sizeBytes !== 'number' ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(sha256)
  )
    throw new Error(invalid)
  return {
    version: field(version),
    releasedAt: date,
    sizeBytes,
    sha256,
    download: asset(download, /\.zip$/i),
    previews: list(previews).map((path) => asset(path, /\.(webp|png|jpe?g)$/i)),
    changelog: list(changelog).map(field)
  }
}

export function parseCatalog(value: unknown) {
  const { schemaVersion, themes } = record(value)
  if (schemaVersion !== 1) throw new Error('Unsupported theme catalog version.')
  const slugs = new Set<string>()
  return list(themes).map((item) => {
    const data = record(item)
    const slug = field(data.slug)
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug) || slugs.has(slug)) throw new Error(invalid)
    slugs.add(slug)
    const releases = list(data.releases)
      .map(parseRelease)
      .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt))
    if (new Set(releases.map((r) => r.version)).size !== releases.length) throw new Error(invalid)
    const latest = releases.find((r) => r.version === data.latestVersion)
    if (!latest) throw new Error(`The latest release for ${slug} is missing.`)
    return {
      slug,
      name: field(data.name),
      author: field(data.author),
      description: field(data.description),
      latest,
      releases
    }
  })
}

export type Theme = ReturnType<typeof parseCatalog>[number]
export type Release = Theme['latest']

export async function loadCatalog(signal: AbortSignal) {
  const response = await fetchResponse(base + 'manifest.json', 'Theme catalog', { cache: 'no-cache', signal })
  return parseCatalog(await parseJson(response, 'theme catalog'))
}
