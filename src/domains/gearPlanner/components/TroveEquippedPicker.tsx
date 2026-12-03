import { Button, Checkbox, Group, Paper, ScrollArea, Stack, Text, TextInput } from '@mantine/core'
import { IconSearch } from '@tabler/icons-react'
import { useState } from 'react'
import type { TroveEquippedItem } from '../troveV5'

function ModifiedGear({ items }: Readonly<{ items: readonly TroveEquippedItem[] }>) {
  const modified = items.filter(
    ({ upgrades, slottedAugments }) => Boolean(upgrades?.length) || Boolean(slottedAugments?.length)
  )
  if (!modified.length) return null
  return (
    <Text component='details' size='xs' ml='lg'>
      <Text component='summary' size='xs' c='dimmed' style={{ cursor: 'pointer' }}>
        Upgrades and augments
      </Text>
      <Stack component='ul' gap={6} pl='md' my={6}>
        {modified.map(({ name, slots, upgrades, slottedAugments }, index) => (
          <li key={JSON.stringify([name, slots, index])}>
            <Text size='xs' fw={600}>
              {name}
            </Text>
            {upgrades?.map((upgrade) => (
              <Text size='xs' key={upgrade}>
                {upgrade}
              </Text>
            ))}
            {slottedAugments?.map(({ name: augment, socket }, position) => (
              <Text size='xs' key={JSON.stringify([socket, augment, position])}>
                {socket ? socket + ' · ' : 'Slotted augment · '}
                {augment}
              </Text>
            ))}
          </li>
        ))}
      </Stack>
    </Text>
  )
}

export default function TroveEquippedPicker({
  rows,
  onCancel,
  onConfirm
}: Readonly<{
  rows: readonly TroveEquippedItem[]
  onCancel: () => void
  onConfirm: (selected: readonly TroveEquippedItem[]) => void
}>) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const grouped = Map.groupBy(rows, ({ character }) => character.toLowerCase())
  const characters = [...grouped]
    .filter(([key]) => key !== '')
    .sort(([, a], [, b]) => a[0].character.localeCompare(b[0].character))
  const visible = characters.filter(([key]) => key.includes(query.trim().toLowerCase()))
  const selectedCount = characters.filter(([key]) => selected.has(key)).length

  return (
    <Stack gap='md'>
      <Text size='sm' c='dimmed'>
        Your Trove inventory is imported. Choose which characters to turn into Equipped setups.
      </Text>
      {characters.length > 0 && (
        <>
          <TextInput
            aria-label='Search Trove characters'
            placeholder='Search characters'
            leftSection={<IconSearch size={16} aria-hidden />}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
            }}
          />
          <Group justify='space-between' gap='xs'>
            <Text size='xs' c='dimmed'>
              {characters.length} {characters.length === 1 ? 'character' : 'characters'} with equipped gear
            </Text>
            <Text size='xs' fw={600} role='status'>
              {selectedCount} selected
            </Text>
          </Group>
          <Paper withBorder>
            <ScrollArea.Autosize mah='min(38dvh, 20rem)' offsetScrollbars>
              <Stack gap='sm' p='sm' role='group' aria-label='Trove characters'>
                {visible.map(([key, items]) => {
                  const upgrades = items.filter((item) => item.upgrades?.length).length
                  const augments = items.reduce((count, item) => count + (item.slottedAugments?.length ?? 0), 0)
                  const counts = [String(items.length) + (items.length === 1 ? ' equipped item' : ' equipped items')]
                  if (upgrades) counts.push(String(upgrades) + ' with boosts or upgrades')
                  if (augments)
                    counts.push(String(augments) + (augments === 1 ? ' slotted augment' : ' slotted augments'))
                  return (
                    <Stack key={key} gap={4}>
                      <Checkbox
                        label={items[0].character}
                        description={counts.join(' · ')}
                        checked={selected.has(key)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked
                          setSelected((previous) => {
                            const next = new Set(previous)
                            if (checked) next.add(key)
                            else next.delete(key)
                            return next
                          })
                        }}
                      />
                      <ModifiedGear items={items} />
                    </Stack>
                  )
                })}
                {!visible.length && (
                  <Text size='sm' c='dimmed'>
                    No characters match your search.
                  </Text>
                )}
              </Stack>
            </ScrollArea.Autosize>
          </Paper>
        </>
      )}
      {grouped.has('') && (
        <Text size='xs' c='dimmed'>
          Some equipped items have no character name in the export.
        </Text>
      )}
      <Group justify='flex-end' gap='xs'>
        <Button variant='default' onClick={onCancel}>
          Skip setup creation
        </Button>
        <Button
          disabled={!selectedCount}
          onClick={() => {
            onConfirm(characters.flatMap(([key, items]) => (selected.has(key) ? items : [])))
          }}
        >
          {selectedCount
            ? 'Create ' + String(selectedCount) + (selectedCount === 1 ? ' setup' : ' setups')
            : 'Create setups'}
        </Button>
      </Group>
    </Stack>
  )
}
