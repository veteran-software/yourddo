import { keyedEntries } from '../../shared/ui/keyedEntries'
import {
  Accordion,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  List,
  Loader,
  Pagination,
  Paper,
  Select,
  Stack,
  Text,
  TextInput
} from '@mantine/core'
import { IconBooks, IconSearch } from '@tabler/icons-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { loadGearPlannerData } from '../gearPlanner/data'
import { formatGearPlannerSetEffect } from '../gearPlanner/sets'
import { createCraftingCatalog } from '../../shared/layout/craftingSession'
import TrackerLayout from '../../shared/layout/TrackerLayout'
import { referenceSets } from './sets'

const useCatalog = createCraftingCatalog(loadGearPlannerData)
const pageSize = 18

export default function SetReferencePage() {
  const load = useCatalog()
  const [sets, setSets] = useState<ReturnType<typeof referenceSets>>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const deferredQuery = useDeferredValue(query)

  useEffect(() => {
    let active = true
    void load()
      .then((data) => {
        if (active) setSets(referenceSets(data))
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [load, attempt])

  const results = useMemo(() => {
    const terms = deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (sets ?? []).filter(
      (set) => (kind === null || set.kind === kind) && terms.every((term) => set.search.includes(term))
    )
  }, [sets, kind, deferredQuery])
  const pages = Math.ceil(results.length / pageSize)
  const currentPage = Math.min(page, Math.max(1, pages))

  return (
    <TrackerLayout
      title='Set & Effect Reference'
      description='Look up DDO set bonuses, find the tier that grants an effect, and see which pieces qualify.'
      guide={
        <List type='ordered' size='sm' spacing='xs'>
          <List.Item>Search for an effect such as Fortification, a set name, or an item you already own.</List.Item>
          <List.Item>Use Set type to narrow the results to Gear or Filigree, then open a matching set.</List.Item>
          <List.Item>
            Check Bonus tiers for the effect and the number of pieces it takes. Look under Qualifying pieces for
            equipment, augments, or filigrees that count toward the set.
          </List.Item>
        </List>
      }
    >
      {failed && (
        <Alert color='red' title='Could not load item sets'>
          <Button
            size='compact-sm'
            variant='light'
            color='red'
            onClick={() => {
              setFailed(false)
              setAttempt((count) => count + 1)
            }}
          >
            Try again
          </Button>
        </Alert>
      )}
      {!failed && sets && (
        <Stack gap='md'>
          <Paper p='md' withBorder>
            <Group align='end' grow wrap='wrap'>
              <TextInput
                label='Search sets, effects, or pieces'
                placeholder='Try Fortification, Saltmarsh, or an item name'
                leftSection={<IconSearch size={16} />}
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value)
                  setPage(1)
                }}
                miw={{ base: '100%', xs: '55%' }}
              />
              <Select
                label='Set type'
                data={['Gear', 'Filigree']}
                placeholder='All sets'
                value={kind}
                clearable
                onChange={(value) => {
                  setKind(value)
                  setPage(1)
                }}
              />
            </Group>
          </Paper>
          <Text size='sm' c='dimmed' role='status'>
            {results.length} {results.length === 1 ? 'set' : 'sets'}
          </Text>
          {results.length ? (
            <Accordion variant='separated' radius='md' chevronPosition='left'>
              {results.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((set) => (
                <Accordion.Item key={set.key} value={encodeURIComponent(set.key)}>
                  <Accordion.Control>
                    <Group justify='space-between' gap='xs' wrap='wrap'>
                      <Text fw={650}>{set.name}</Text>
                      <Group gap='xs'>
                        <Badge variant='light' color={set.kind === 'Gear' ? 'blue' : 'grape'}>
                          {set.kind}
                        </Badge>
                        <Text size='xs' c='dimmed'>
                          {set.thresholds.map((tier) => tier.threshold).join(' / ')} pieces
                        </Text>
                      </Group>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap='lg'>
                      <Stack gap='xs'>
                        <Text fw={650}>Bonus tiers</Text>
                        {set.thresholdMode === 'highestOnly' && (
                          <Text size='sm' c='dimmed'>
                            The highest qualifying tier applies.
                          </Text>
                        )}
                        {keyedEntries(set.thresholds).map(({ key, value: tier }) => (
                          <Paper key={key} p='sm' withBorder>
                            <Stack gap={4}>
                              <Group gap='xs'>
                                <Badge variant='light'>
                                  {tier.threshold} {tier.threshold === 1 ? 'piece' : 'pieces'}
                                </Badge>
                                {(tier.requirement ?? tier.requiredItem) && (
                                  <Text size='xs' c='dimmed'>
                                    {tier.requirement ?? 'Requires ' + (tier.requiredItem ?? '')}
                                  </Text>
                                )}
                              </Group>
                              {keyedEntries(tier.effects).map(({ key: effectKey, value: effect }) => (
                                <Text
                                  key={effectKey}
                                  size='sm'
                                  fw={
                                    query.trim() &&
                                    formatGearPlannerSetEffect(effect)
                                      .toLowerCase()
                                      .includes(query.trim().toLowerCase())
                                      ? 700
                                      : 400
                                  }
                                >
                                  {formatGearPlannerSetEffect(effect)}
                                </Text>
                              ))}
                            </Stack>
                          </Paper>
                        ))}
                      </Stack>
                      <Box>
                        <Text fw={650} mb='xs'>
                          Qualifying pieces
                        </Text>
                        {set.members.length ? (
                          <Stack gap='xs'>
                            {keyedEntries(set.members).map(({ key, value: member }) => (
                              <Group
                                key={key}
                                justify='space-between'
                                gap={4}
                                pb={6}
                                style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
                              >
                                <Text size='sm'>{member.name}</Text>
                                <Text size='xs' c='dimmed'>
                                  {[...member.sources].join(' / ')}
                                  {member.level > 0 && ' · ML ' + String(member.level)}
                                </Text>
                              </Group>
                            ))}
                          </Stack>
                        ) : (
                          <Text size='sm' c='dimmed'>
                            No qualifying pieces are listed in the current catalog.
                          </Text>
                        )}
                      </Box>
                    </Stack>
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          ) : (
            <Paper withBorder p='xl'>
              <Stack align='center' gap='xs' ta='center'>
                <IconBooks size={28} />
                <Text fw={650}>No matching sets</Text>
                <Button
                  variant='subtle'
                  onClick={() => {
                    setQuery('')
                    setKind(null)
                    setPage(1)
                  }}
                >
                  Clear filters
                </Button>
              </Stack>
            </Paper>
          )}
          {pages > 1 && <Pagination total={pages} value={currentPage} onChange={setPage} siblings={1} m='auto' />}
        </Stack>
      )}
      {!failed && !sets && (
        <Group role='status' gap='xs'>
          <Loader size='xs' />
          <Text size='sm'>Loading set bonuses…</Text>
        </Group>
      )}
    </TrackerLayout>
  )
}
