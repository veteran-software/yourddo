import { ActionIcon, Button, Group, Stack, Tabs, Text, TextInput } from '@mantine/core'
import { IconMinus, IconPlus, IconSearch } from '@tabler/icons-react'
import { useState } from 'react'
import { GameIcon } from './artwork'
import type { Catalog } from './catalog'
import { epicCompletionist, pastLifeProgress, pastLifeTabs, setPastLifeCount } from './pastLives'
import styles from './builder.module.css'

export function PastLives({
  data,
  saved,
  update
}: Readonly<{
  data: Catalog
  saved: number[]
  update: (ids: number[]) => void
}>) {
  const [search, setSearch] = useState('')
  const progress = pastLifeProgress(data, saved)
  const query = search.trim().toLowerCase()
  const epicStep = data.destinyRules.epicPastLivesPerCompletionistPoint
  const epicCopies = Math.min(
    Math.floor(progress.epic / epicStep),
    data.feats.get(epicCompletionist)?.maxAcquisitions ?? Infinity
  )
  const available = saved.filter(id => progress.selectableIds.has(id))
  const status = {
    Heroic: `${String(progress.heroicFamilies)}/${String(progress.heroicTotal)} class families · Heroic Completionist at level 3`,
    Racial: `${String(progress.racial)}/${String(progress.rows.Racial.length)} races at 3 lives · ${String(progress.racial)} racial AP earned`,
    Iconic: '',
    Epic: `${String(progress.epic)} lives · ${String(epicCopies)} permanent Destiny Points from Epic Completionist`
  }
  return (
    <Stack p='md' gap='sm'>
      <Text size='xs' c='dimmed'>
        Past lives apply their bonuses here and set your starting ability-point budget. An Iconic reincarnation and
        its Heroic class reward count as one. Epic lives leave the starting budget unchanged.
      </Text>
      {available.length < saved.length && (
        <Button variant='light' onClick={() => {
          update(available)
        }}>Remove unavailable past lives</Button>
      )}
      <Tabs defaultValue='Heroic' keepMounted={false}>
        <Tabs.List>
          {pastLifeTabs.map((tab) => (
            <Tabs.Tab key={tab} value={tab}>
              {tab}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <TextInput
          mt='sm'
          aria-label='Find a past life'
          placeholder='Find a past life'
          leftSection={<IconSearch size={15} />}
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value)
          }}
        />
        {pastLifeTabs.map((tab) => {
          const rows = progress.rows[tab]
            .filter((row) => row.name.toLowerCase().includes(query))
            .toSorted((a, b) => a.name.localeCompare(b.name))
          return (
            <Tabs.Panel key={tab} value={tab} pt='xs'>
              {status[tab] && (
                <Text size='xs' mb='xs' c='dimmed' aria-live='polite'>
                  {status[tab]}
                  {tab === 'Racial' && progress.racial === progress.rows.Racial.length && progress.racial > 0
                    ? ' · Racial Completionist earned'
                    : ''}
                  {tab === 'Heroic' && progress.heroicFamilies === progress.heroicTotal && progress.heroicTotal > 0
                    ? ' · Eligible'
                    : ''}
                </Text>
              )}
              <table className={styles.skillTable}>
                <thead>
                  <tr>
                    <th scope='col'>Past life</th>
                    <th scope='col'>Count</th>
                    <th scope='col'>Adjust</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const count = progress.count(row)
                    return (
                      <tr key={row.id}>
                        <th scope='row'>
                          <span>
                            <GameIcon id={row.iconId} size={20} />
                            {row.name}
                          </span>
                        </th>
                        <td>
                          {count}/{row.max}
                        </td>
                        <td>
                          <Group gap={3} wrap='nowrap' justify='flex-end'>
                            <ActionIcon
                              variant='subtle'
                              size='sm'
                              aria-label={'Remove one ' + row.name + ' past life'}
                              disabled={count === 0}
                              onClick={() => {
                                update(setPastLifeCount(saved, row, count - 1))
                              }}
                            >
                              <IconMinus size={14} />
                            </ActionIcon>
                            <ActionIcon
                              variant='light'
                              size='sm'
                              aria-label={'Add one ' + row.name + ' past life'}
                              disabled={count >= row.max}
                              onClick={() => {
                                update(setPastLifeCount(saved, row, count + 1))
                              }}
                            >
                              <IconPlus size={14} />
                            </ActionIcon>
                          </Group>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {rows.length === 0 && (
                <Text size='sm' c='dimmed'>
                  No matching past lives.
                </Text>
              )}
            </Tabs.Panel>
          )
        })}
      </Tabs>
    </Stack>
  )
}
