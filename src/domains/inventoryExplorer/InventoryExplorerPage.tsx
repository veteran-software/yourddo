import {
  Accordion,
  Badge,
  Button,
  Group,
  List,
  Pagination,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title
} from '@mantine/core'
import { IconBackpack, IconSearch } from '@tabler/icons-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { hardcoreSeasonFilters } from '../gearPlanner/hardcoreSeasons'
import { TroveImport } from '../gearPlanner/components/TroveInventory'
import { supportsSeasonSearch, troveCharacterNames } from '../gearPlanner/trove'
import { useTroveInventory } from '../gearPlanner/troveContext'
import TrackerLayout from '../../shared/layout/TrackerLayout'
import { filterInventory, inventoryEntries, storageLocations } from './inventory'

const pageSize = 35
const bindings = [
  { value: 'character', label: 'Character-bound' },
  { value: 'transferable', label: 'Transferable' },
  { value: 'unknown', label: 'No binding recorded' }
]

function InventoryResults({ items, season }: Readonly<{
  items: ReturnType<typeof filterInventory>
  season: string | null
}>) {
  if (!items.length) {
    return (
      <Paper withBorder p='lg'>
        <Text c='dimmed'>
          {season
            ? 'No matching copies in your Trove import have this seasonal enchantment.'
            : 'No inventory matches these filters.'}
        </Text>
      </Paper>
    )
  }
  return (
    <Accordion variant='separated' multiple>
      {items.map(({ id, name, rows, total }) => (
        <Accordion.Item key={id} value={encodeURIComponent(id)}>
          <Accordion.Control>
            <Group component='span' justify='space-between' gap='xs'>
              <Text component='span' fw={600} size='sm' style={{ overflowWrap: 'anywhere' }}>
                {name}
              </Text>
              <Badge variant='light' color={total === null ? 'gray' : 'teal'}>
                {total === null ? 'Owned' : '×' + total.toLocaleString()}
              </Badge>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap='xs'>
              {rows.map(({ location, quantity, bindingLabel, minimumLevel, seasons, mythicBoosts }, index) => (
                <Group
                  key={JSON.stringify([location, bindingLabel, index])}
                  justify='space-between'
                  align='flex-start'
                >
                  <div>
                    <Group gap='xs'>
                      {location && <Text size='sm'>{location}</Text>}
                      {minimumLevel !== undefined && (
                        <Badge size='sm' variant='light'>
                          ML {minimumLevel}
                        </Badge>
                      )}
                    </Group>
                    {seasons.map((seasonName) => (
                      <Text size='xs' key={seasonName}>{seasonName}</Text>
                    ))}
                    {mythicBoosts.map((boost) => (
                      <Text size='xs' key={boost}>{boost}</Text>
                    ))}
                    {bindingLabel && <Text size='xs' c='dimmed'>{bindingLabel}</Text>}
                  </div>
                  {quantity !== null && (
                    <Text size='sm' fw={600}>
                      ×{quantity.toLocaleString()}
                    </Text>
                  )}
                </Group>
              ))}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  )
}

export default function InventoryExplorerPage() {
  const { inventory, importedAt } = useTroveInventory()
  const [query, setQuery] = useState('')
  const [character, setCharacter] = useState<string | null>(null)
  const [storage, setStorage] = useState<string | null>(null)
  const canSearchSeasons = supportsSeasonSearch(inventory)
  const [season, setSeason] = useState<string | null>(null)
  const [binding, setBinding] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const deferredQuery = useDeferredValue(query)
  const items = useMemo(() => inventoryEntries(inventory), [inventory])
  const names = useMemo(() => troveCharacterNames(inventory), [inventory])
  if (character !== null && !names.includes(character)) {
    setCharacter(null)
    setPage(1)
  }
  if (season && !canSearchSeasons) setSeason(null)
  const results = useMemo(
    () => filterInventory(items, { query: deferredQuery, character, storage, binding, season }),
    [items, deferredQuery, character, storage, binding, season]
  )
  const pages = Math.ceil(results.length / pageSize)
  const currentPage = Math.min(page, Math.max(1, pages))
  const start = (currentPage - 1) * pageSize
  const clear = () => {
    setQuery('')
    setCharacter(null)
    setStorage(null)
    setBinding(null)
    setSeason(null)
    setPage(1)
  }

  return (
    <TrackerLayout
      title='Inventory Explorer'
      description='Find gear and ingredients across your imported Trove inventory.'
      guide={
        <List type='ordered' size='sm' spacing='xs'>
          <List.Item>
            Open Import Trove. For Dungeon Helper Trove v5, select your server folder or its JSON snapshots.
            For Legacy CSV, choose TroveExport.Inventory.csv.
          </List.Item>
          <List.Item>
            Search for an item or ingredient by name. Use Character or Storage to narrow the results.
          </List.Item>
          <List.Item>
            Expand an item to see which characters or storage locations hold it, along with quantities and
            binding when the import includes those details.
          </List.Item>
        </List>
      }
    >
      <Stack gap='md'>
        <Group justify='space-between'>
          <Text size='sm' c='dimmed'>
            {importedAt
              ? 'Imported ' +
                new Date(importedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
              : 'Trove inventory'}
          </Text>
          <TroveImport />
        </Group>
        {items.some(item => item.rows.some(row => row.quantity === null || !row.bindingLabel)) &&
          <Text size='sm' c='dimmed'>This import omits some quantities or binding details. Reimport a Trove snapshot to refresh them.</Text>}
        {items.length > 0 ? (
          <>
            <Paper withBorder p='md'>
              <Stack gap='sm'>
                <TextInput
                  label='Find an item or ingredient'
                  placeholder={canSearchSeasons ? 'Search by item or hardcore season name' : 'Search by item name'}
                  leftSection={<IconSearch size={16} />}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value)
                    setPage(1)
                  }}
                />
                <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} spacing='sm'>
                  <Select
                    label='Character'
                    data={names}
                    value={character}
                    placeholder='All characters and shared storage'
                    clearable
                    searchable
                    onChange={(value) => {
                      setCharacter(value)
                      setPage(1)
                    }}
                  />
                  <Select
                    label='Storage'
                    data={storageLocations}
                    value={storage}
                    placeholder='All locations'
                    clearable
                    onChange={(value) => {
                      setStorage(value)
                      setPage(1)
                    }}
                  />
                  <Select
                    label='Binding'
                    data={bindings}
                    value={binding}
                    placeholder='All binding types'
                    clearable
                    onChange={(value) => {
                      setBinding(value)
                      setPage(1)
                    }}
                  />
                  <Select
                    label='Hardcore season'
                    placeholder={canSearchSeasons ? 'No season filter' : 'Requires Trove v5 import'}
                    disabled={!canSearchSeasons}
                    clearable
                    data={hardcoreSeasonFilters}
                    value={season}
                    onChange={(value) => {
                      setSeason(value)
                      setPage(1)
                    }}
                  />
                </SimpleGrid>
              </Stack>
            </Paper>
            <Group justify='space-between'>
              <Text size='sm' fw={600} role='status'>
                {results.length.toLocaleString()} {results.length === 1 ? 'item' : 'items'}
              </Text>
              {(query.length > 0 || character !== null || storage !== null || binding !== null || season !== null) && (
                <Button variant='subtle' size='compact-sm' onClick={clear}>
                  Clear filters
                </Button>
              )}
            </Group>
            <InventoryResults items={results.slice(start, start + pageSize)} season={season} />
            {pages > 1 && <Pagination total={pages} value={currentPage} onChange={setPage} size='sm' mx='auto' />}
          </>
        ) : (
          <Paper withBorder p='xl'>
            <Stack gap='xs' align='center' ta='center'>
              <IconBackpack size={30} aria-hidden />
              <Title order={2} size='h4'>
                Import your Trove inventory
              </Title>
              <Text size='sm' c='dimmed'>
                Your holdings will appear here by item name, with counts and storage locations.
              </Text>
            </Stack>
          </Paper>
        )}
      </Stack>
    </TrackerLayout>
  )
}
