import {
  Alert,
  Anchor,
  Button,
  Center,
  Code,
  CopyButton,
  Divider,
  Group,
  List,
  Loader,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip
} from '@mantine/core'
import { IconArrowLeft, IconDownload, IconSearch } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { loadCatalog, type Theme, type Release } from './catalog'
import { cachedStatistics, loadStatistics, type ThemeDownloadStatistics, type ThemeDownloadCounts } from './statistics'
import { snapshot } from './snapshot'
import RouteSeo from '../../shared/seo/RouteSeo'
import { themeSeo } from './themeSeo'
import InstallationGuide from './InstallationGuide'
import Preview from './Preview'
import styles from './themes.module.css'

function releaseDate(release: Release) {
  return new Date(release.releasedAt).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
}

function Download({ release, secondary = false }: Readonly<{ release: Release; secondary?: boolean }>) {
  const { sizeBytes } = release
  const unit = Math.min(Math.floor(Math.log10(sizeBytes) / 3), 3)
  const size = Number((sizeBytes / 1000 ** unit).toFixed(1))
  return (
    <Button
      component='a'
      href={release.download}
      download
      variant={secondary ? 'default' : 'filled'}
      leftSection={<IconDownload size={18} />}
    >
      Download · {size} {['B', 'KB', 'MB', 'GB'][unit]}
    </Button>
  )
}

function downloadLabel(count: number) {
  return count.toLocaleString() + (count === 1 ? ' download' : ' downloads')
}

function DownloadCount({ total, allVersions }: Readonly<{ total: number; allVersions: boolean }>) {
  return (
    <Tooltip
      multiline
      w={260}
      events={{ hover: true, focus: true, touch: true }}
      label='Approximate completed downloads since tracking began. Statistics are updated every eight hours.'
    >
      <Group component='span' tabIndex={0} gap={4} style={{ cursor: 'help' }}>
        <IconDownload size={16} aria-hidden />
        <Text component='span' size='sm' fw={600}>
          {downloadLabel(total)}
          {allVersions && ' across all releases'}
        </Text>
      </Group>
    </Tooltip>
  )
}

function History({ theme, counts }: Readonly<{ theme: Theme; counts?: ThemeDownloadCounts }>) {
  return (
    <details className={styles.disclosure}>
      <summary>Release history ({theme.releases.length})</summary>
      {theme.releases.map((release) => {
        const downloads = counts?.releases[release.version]
        return (
          <Stack key={release.version} gap='xs' mt='md'>
            <Divider />
            <Group justify='space-between'>
              <div>
                <Text fw={600}>
                  v{release.version} {release.version === theme.latest.version && '· Latest'} · {releaseDate(release)}
                </Text>
                {theme.releases.length > 1 && typeof downloads === 'number' && (
                  <Text size='sm' c='dimmed'>
                    {downloadLabel(downloads)}
                  </Text>
                )}
              </div>
              <Download release={release} secondary />
            </Group>
            {release.changelog.length > 0 && (
              <List size='sm'>
                {release.changelog.map((line, index) => (
                  <List.Item key={index}>{line}</List.Item>
                ))}
              </List>
            )}
            <details className={styles.disclosure}>
              <summary>SHA-256 checksum</summary>
              <Group mt='xs'>
                <Code style={{ overflowWrap: 'anywhere' }}>{release.sha256}</Code>
                <CopyButton value={release.sha256}>
                  {({ copied, copy }) => (
                    <Button variant='default' size='xs' onClick={copy}>
                      {copied ? 'Copied' : 'Copy checksum'}
                    </Button>
                  )}
                </CopyButton>
              </Group>
            </details>
          </Stack>
        )
      })}
    </details>
  )
}

function ThemeCard({
  theme,
  feature,
  detail = false,
  statistics
}: Readonly<{ theme: Theme; feature: boolean; detail?: boolean; statistics?: ThemeDownloadStatistics }>) {
  const { name, author, description, latest } = theme
  const counts = statistics && Object.hasOwn(statistics.themes, theme.slug) ? statistics.themes[theme.slug] : undefined
  const current = counts?.releases[latest.version]
  return (
    <Paper withBorder p='md' className={feature ? styles.feature : undefined} style={{ overflowWrap: 'anywhere' }}>
      <Preview featured={feature} key={latest.previews[0]} name={name} images={latest.previews} />
      <Stack gap='md' mt={feature ? 0 : 'md'}>
        <div>
          <Title order={detail ? 1 : 2}>{name}</Title>
          <Text c='dimmed'>by {author}</Text>
        </div>
        <Text lineClamp={detail ? undefined : 4} style={{ whiteSpace: 'pre-line' }}>
          {description}
        </Text>
        <Stack gap={4}>
          <Group gap='sm'>
            <Text size='sm' fw={600}>
              v{latest.version} · Updated {releaseDate(latest)}
            </Text>
            {counts && (
              <DownloadCount total={counts.totalDownloads} allVersions={detail && theme.releases.length > 1} />
            )}
          </Group>
          {detail && counts && statistics && (
            <>
              {theme.releases.length > 1 && typeof current === 'number' && (
                <Text size='sm'>
                  {downloadLabel(current)} for v{latest.version}
                </Text>
              )}
              <Text size='xs' c='dimmed'>
                Tracking since{' '}
                {new Date(statistics.trackingStartedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })} · Stats
                updated{' '}
                {new Date(statistics.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
              </Text>
            </>
          )}
        </Stack>
        <Group gap='xs'>
          {!detail && (
            <Button component={Link} to={`/themes/${theme.slug}`} variant='default'>
              View Details
            </Button>
          )}
          <Download release={latest} />
        </Group>
        {detail && (
          <>
            <Divider />
            <History theme={theme} counts={counts} />
          </>
        )}
      </Stack>
    </Paper>
  )
}

function Gallery({ themes, statistics }: Readonly<{ themes: Theme[]; statistics?: ThemeDownloadStatistics }>) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('Name')
  const sorts = ['Name', 'Recently updated']
  if (statistics && themes.some((t) => Object.hasOwn(statistics.themes, t.slug))) sorts.push('Most Downloaded')
  const matches = themes
    .filter((t) => [t.name, t.author, t.description].some((s) => s.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name)
      if (sort === 'Most Downloaded') {
        const totals = statistics?.themes
        return (totals?.[b.slug]?.totalDownloads ?? -1) - (totals?.[a.slug]?.totalDownloads ?? -1) || byName
      }
      return sort === 'Name' ? byName : b.latest.releasedAt.localeCompare(a.latest.releasedAt) || byName
    })
  return (
    <>
      {themes.length > 1 && (
        <Group align='end'>
          <TextInput
            flex='1 1 16rem'
            label='Search themes'
            placeholder='Name, author or description'
            leftSection={<IconSearch size={18} />}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
            }}
          />
          <NativeSelect
            label='Sort by'
            data={sorts}
            value={sort}
            onChange={(event) => {
              setSort(event.currentTarget.value)
            }}
          />
        </Group>
      )}
      {!matches.length ? (
        <Text role='status'>{themes.length ? 'No themes match your search.' : 'No UI themes are available yet.'}</Text>
      ) : (
        <SimpleGrid cols={matches.length === 1 ? 1 : { base: 1, sm: 2, xl: 3 }}>
          {matches.map((theme) => (
            <ThemeCard statistics={statistics} key={theme.slug} theme={theme} feature={matches.length === 1} />
          ))}
        </SimpleGrid>
      )}
    </>
  )
}

export default function ThemesPage() {
  const { slug } = useParams()
  const [statistics, setStatistics] = useState(cachedStatistics)
  useEffect(() => {
    void loadStatistics().then(setStatistics)
  }, [])
  const [liveThemes, setThemes] = useState<Theme[]>()
  const initial = snapshot?.themes
  const themes = liveThemes ?? (!slug || initial?.some((t) => t.slug === slug) ? initial : undefined)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void loadCatalog(controller.signal)
      .then(setThemes)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load themes.')
      })
    return () => {
      controller.abort()
    }
  }, [attempt])
  const selected = themes?.find((t) => t.slug === slug)
  return (
    <Stack p={{ base: 'sm', sm: 'xl' }} maw={1180} mx='auto' gap='lg'>
      <RouteSeo config={themeSeo(slug, themes)} />
      <Group justify='space-between'>
        {slug ? (
          <Anchor component={Link} to='/themes'>
            <Group gap={4}>
              <IconArrowLeft size={18} />
              All UI Themes
            </Group>
          </Anchor>
        ) : (
          <div>
            <Title>UI Themes</Title>
            <Text c='dimmed'>Custom interface skins for Dungeons &amp; Dragons Online</Text>
          </div>
        )}
        <InstallationGuide />
      </Group>
      {error && (
        <Alert
          color='red'
          title={themes ? 'Showing saved themes. Could not refresh the catalog.' : 'Could not load UI themes'}
        >
          <Stack align='start'>
            {error}
            <Button
              variant='default'
              onClick={() => {
                setError('')
                retry((n) => n + 1)
              }}
            >
              Try again
            </Button>
          </Stack>
        </Alert>
      )}
      {!themes ? (
        error ? null : (
          <Center mih={160} role='status'>
            <Loader size='sm' mr='xs' />
            Loading themes…
          </Center>
        )
      ) : !slug ? (
        <Gallery statistics={statistics} themes={themes} />
      ) : selected ? (
        <ThemeCard statistics={statistics} key={selected.slug} theme={selected} feature detail />
      ) : (
        <Alert title='Theme not found'>This theme is unavailable. Check the link or browse all UI themes.</Alert>
      )}
    </Stack>
  )
}
