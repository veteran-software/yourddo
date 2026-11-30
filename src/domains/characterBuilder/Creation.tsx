import { Paper, Title, Button, Group, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import type { Catalog } from './catalog'
import { eligibleAlignments } from './sheet'
import { abilities, maxAbilityTome, maxSkillTome, ownedAbilityTome, type Build } from './model'
import styles from './builder.module.css'
import { StartingAbilities } from './StartingAbilities'
import type { PointBuy } from './pointBuy'
import { Amount, Picker } from './controls'
export function Creation({
  b,
  data,
  update,
  train,
  pointBuy
}: {
  pointBuy: PointBuy
  b: Build
  data: Catalog
  train: () => void
  update: (patch: Partial<Build>) => void
}) {
  const [skillSearch, setSkillSearch] = useState('')
  const [past, setPast] = useState<number | null>(null)
  const iconics = [...data.classes.values()].filter((c) => c.kind === 'iconic')
  const alignments = eligibleAlignments(b, data)
  const race = data.races.get(b.raceId ?? -1)
  const pastOptions = [...data.feats.values()].filter(
    (f) =>
      f.file.startsWith('feat/past-life/') && b.pastLives.filter((id) => id === f.id).length < (f.maxAcquisitions ?? 1)
  )
  return (
    <div className={styles.panelGrid}>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Character
        </Title>
        <Stack className={styles.panelBody}>
          <TextInput
            label='Character name'
            value={b.name}
            onChange={(e) => {
              update({ name: e.currentTarget.value })
            }}
          />
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Select
              label='Origin'
              searchable
              value={String(b.iconicId ?? 0)}
              data={[
                { value: '0', label: 'Standard character' },
                ...iconics.map((c) => ({ value: String(c.id), label: c.name }))
              ]}
              onChange={(v) => {
                const c = data.classes.get(Number(v))
                const origin = {
                  iconicId: c?.id ?? null,
                  raceId: c?.raceId ?? null,
                  levels: b.levels.map((l, i) => (i === 0 ? { ...l, classId: c?.startingClassId ?? l.classId } : l))
                }
                const options = eligibleAlignments({ ...b, ...origin }, data)
                update({ ...origin, alignment: options.length === 1 ? options[0] : b.alignment })
              }}
            />
            <Picker
              label='Race'
              id={b.raceId}
              disabled={b.iconicId !== null}
              items={[...data.races.values()]
                .filter((r) => b.iconicId !== null || !r.iconicClassId)
                .map((r) => ({ ...r, iconId: r.maleIconId ?? r.femaleIconId }))}
              onPick={(raceId) => {
                update({ raceId })
              }}
            />
          </SimpleGrid>
          {race && <Text size='sm'>{race.description}</Text>}
          <Select
            label='Alignment'
            value={alignments.includes(b.alignment) ? b.alignment : null}
            data={alignments}
            error={
              !alignments.length
                ? 'The planned heroic classes have no common alignment. Change a class in Training.'
                : !alignments.includes(b.alignment)
                  ? 'Choose an alignment allowed by the planned classes.'
                  : undefined
            }
            onChange={(alignment) => {
              if (alignment) update({ alignment })
            }}
          />
          <Button size='xs' variant='light' disabled={!race} onClick={train}>
            Train level 1
          </Button>
        </Stack>
      </Paper>
      <StartingAbilities b={b} pointBuy={pointBuy} update={update} />
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Ability tomes
        </Title>
        <div className={styles.panelBody}>
          <Text size='sm' mb='xs'>
            Enter consumed tomes up to +8. Their inherent bonuses unlock as the character levels, beginning after
            creation.
          </Text>
          <Amount
            label='Supreme Tome of Ability'
            max={maxAbilityTome}
            value={b.supremeTome}
            change={(v) => {
              update({ supremeTome: v ?? 0 })
            }}
          />
          <Text size='xs' c='dimmed'>
            Applies to all six abilities. A higher individual tome takes precedence.
          </Text>
          <SimpleGrid cols={{ base: 2, sm: 3 }}>
            {abilities.map((a) => (
              <div key={a}>
                <Amount
                  label={a + ' tome'}
                  max={maxAbilityTome}
                  value={b.tomes[a] ?? 0}
                  change={(v) => {
                    update({ tomes: { ...b.tomes, [a]: v ?? 0 } })
                  }}
                />
                <Text size='xs' c='dimmed'>
                  Owned +{ownedAbilityTome(b, a)}
                </Text>
              </div>
            ))}
          </SimpleGrid>
        </div>
      </Paper>
      <Paper withBorder component='section' aria-label='Skill tomes' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Skill tomes
        </Title>
        <div className={styles.panelBody}>
          <Text size='sm'>
            Record the highest consumed tome for each skill, up to +5. Its inherent bonus is separate from trained
            ranks.
          </Text>
          <TextInput
            aria-label='Find a skill tome'
            placeholder='Find a skill'
            value={skillSearch}
            onChange={(e) => {
              setSkillSearch(e.currentTarget.value)
            }}
          />
          <div className={styles.choiceList}>
            <SimpleGrid cols={2} spacing='xs'>
              {[...data.skills.values()]
                .filter((skill) => skill.name.toLowerCase().includes(skillSearch.trim().toLowerCase()))
                .map((skill) => (
                  <Amount
                    key={skill.id}
                    label={skill.name + ' skill tome'}
                    value={b.skillTomes[skill.id] ?? 0}
                    max={maxSkillTome}
                    change={(v) => {
                      update({ skillTomes: { ...b.skillTomes, [skill.id]: v ?? 0 } })
                    }}
                  />
                ))}
            </SimpleGrid>
          </div>
        </div>
      </Paper>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Account bonuses
        </Title>
        <div className={styles.panelBody}>
          <Stack gap='xs'>
            <SimpleGrid cols={{ base: 2, sm: 2 }}>
              {(
                [
                  ['racialAP', 'Bonus racial AP'],
                  ['universalAP', 'Bonus universal AP'],
                  ['inherentFate', 'Inherent Fate Points'],
                  ['destinyTomes', 'Destiny Tome points']
                ] as const
              ).map(([key, label]) => (
                <Amount
                  key={key}
                  label={label}
                  value={b[key]}
                  change={(v) => {
                    update({ [key]: v ?? 0 })
                  }}
                />
              ))}
            </SimpleGrid>
            <Picker label='Past life or completionist feat' items={pastOptions} id={past} onPick={setPast} />
            <Button
              variant='light'
              disabled={!pastOptions.some((f) => f.id === past)}
              onClick={() => {
                if (past !== null && pastOptions.some((f) => f.id === past))
                  update({ pastLives: [...b.pastLives, past] })
              }}
            >
              Add past life
            </Button>
            {b.pastLives.map((id, i) => (
              <Group key={i} justify='space-between'>
                <Text size='sm'>{data.feats.get(id)?.name ?? id}</Text>
                <Button
                  size='compact-xs'
                  variant='subtle'
                  onClick={() => {
                    update({ pastLives: b.pastLives.filter((_, n) => n !== i) })
                  }}
                >
                  Remove
                </Button>
              </Group>
            ))}
          </Stack>
        </div>
      </Paper>
    </div>
  )
}
