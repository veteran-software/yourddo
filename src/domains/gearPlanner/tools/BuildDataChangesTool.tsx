import { Accordion, Alert, Badge, Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { IconArrowsDiff } from '@tabler/icons-react'
import type { DataRevision } from '../../../shared/data/loadDataset'
import { buildRevisionChanges, revisionSections, type useBuildRevision } from '../buildRevision'

const releaseLabel = ({ gameVersion, dataVersion }: DataRevision) =>
  'U' + gameVersion + ' · Data ' + String(dataVersion)

export default function BuildDataChangesTool({
  revision,
  report,
  hasGear
}: Readonly<{
  revision: DataRevision | undefined
  report: ReturnType<typeof useBuildRevision>
  hasGear: boolean
}>) {
  if (!revision || report?.error) {
    return (
      <Alert color='yellow' title='Build data history unavailable'>
        {revision
          ? 'Allow browser storage to keep a baseline for this setup.'
          : 'The current game data has no release identifier.'}
      </Alert>
    )
  }
  if (!report?.comparison) {
    return (
      <Paper withBorder p='md'>
        <Stack gap='xs' align='start'>
          <Badge variant='light'>{releaseLabel(revision)}</Badge>
          <Text fw={650}>{hasGear ? 'Baseline saved' : 'Equip gear to start tracking changes'}</Text>
          <Text size='sm' c='dimmed'>
            {hasGear
              ? 'When the catalog updates, this browser will compare this setup with its last snapshot.'
              : 'This browser saves a baseline for each setup you view with gear equipped.'}
          </Text>
        </Stack>
      </Paper>
    )
  }
  const { before, after } = report.comparison
  const sections = revisionSections.map((section) => ({
    section,
    rows: buildRevisionChanges(before, after, section)
  }))
  const visible = sections.filter(({ rows }) => rows.length > 0)

  return (
    <Stack gap='md'>
      <Paper p='md' withBorder>
        <Stack gap='xs'>
          <Group gap='sm'>
            <Badge color='gray' variant='light'>
              {releaseLabel(before.revision)}
            </Badge>
            <IconArrowsDiff aria-hidden size={17} />
            <Badge variant='light'>{releaseLabel(after.revision)}</Badge>
          </Group>
          <Text size='sm' c='dimmed'>
            Compares the last saved snapshot with the first time this setup loaded on the current release.
          </Text>
        </Stack>
      </Paper>
      {visible.length === 0 ? (
        <Text size='sm' c='dimmed'>
          No changes to this setup across these releases.
        </Text>
      ) : (
        <Accordion variant='separated' defaultValue={visible[0].section}>
          {visible.map(({ section, rows }) => (
            <Accordion.Item key={section} value={section}>
              <Accordion.Control>
                <Group gap='xs'>
                  <Text fw={650}>{section}</Text>
                  <Badge variant='light' color='gray'>
                    {rows.length}
                  </Badge>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap='xs'>
                  {rows.map((row) => (
                    <Paper key={row.label} withBorder p='sm'>
                      <Stack gap='xs'>
                        <Group justify='space-between' gap='xs'>
                          <Text size='sm' fw={650}>
                            {row.label}
                          </Text>
                          <Badge
                            variant='light'
                            color={({ gain: 'teal', loss: 'red' } as Record<string, string>)[row.direction] ?? 'gray'}
                          >
                            {row.delta}
                          </Badge>
                        </Group>
                        <SimpleGrid spacing='xs' cols={{ base: 1, xs: 2 }}>
                          <Stack gap={3}>
                            <Text size='xs' c='dimmed' fw={600}>
                              Previous
                            </Text>
                            <Text size='sm' style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                              {row.before}
                            </Text>
                          </Stack>
                          <Stack gap={3}>
                            <Text size='xs' c='dimmed' fw={600}>
                              Current
                            </Text>
                            <Text size='sm' style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                              {row.after}
                            </Text>
                          </Stack>
                        </SimpleGrid>
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      )}
    </Stack>
  )
}
