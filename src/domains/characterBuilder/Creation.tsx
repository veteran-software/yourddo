import { Paper, Title, Button, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import type { Catalog } from './catalog'
import { eligibleAlignments } from './sheet'
import type { Build } from './model'
import styles from './builder.module.css'
import { StartingAbilities } from './StartingAbilities'
import type { PointBuy } from './pointBuy'
import { Picker } from './controls'
export function Creation({
  b,
  data,
  update,
  train,
  pointBuy
}: Readonly<{
  pointBuy: PointBuy
  b: Build
  data: Catalog
  train: () => void
  update: (patch: Partial<Build>) => void
}>) {
  const iconics = [...data.classes.values()].filter((c) => c.kind === 'iconic')
  const alignments = eligibleAlignments(b, data)
  let alignmentError: string | undefined
  if (!alignments.length)
    alignmentError = 'The planned classes and feats have no common alignment. Review their levels in Training.'
  else if (!alignments.includes(b.alignment))
    alignmentError = 'Choose an alignment allowed by the planned classes and feats.'
  const iconic = data.classes.get(b.iconicId ?? -1)
  const race = data.races.get(iconic?.raceId ?? b.raceId ?? -1)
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
              id={race?.id ?? null}
              disabled={b.iconicId !== null}
              items={[...data.races.values()]
                .filter((r) => b.iconicId !== null || !r.iconicClassId)
                .map((r) => ({ ...r, iconId: r.maleIconId ?? r.femaleIconId, variant: r.iconicClassId ? data.classes.get(r.iconicClassId)?.name : 'Standard race' }))}
              onPick={(raceId) => {
                update({ raceId })
              }}
            />
          </SimpleGrid>
          {iconic?.startingClassId &&
            (b.levels[0].classId !== iconic.startingClassId || b.raceId !== iconic.raceId) && (
              <Button
                size='xs'
                variant='light'
                onClick={() => {
                  update({
                    raceId: iconic.raceId ?? null,
                    levels: b.levels.map((l, i) => (i === 0 ? { ...l, classId: iconic.startingClassId ?? null } : l))
                  })
                }}
              >
                Apply {iconic.name} starting class and race
              </Button>
            )}
          {race && <Text size='sm'>{race.description}</Text>}
          <Select
            label='Alignment'
            value={alignments.includes(b.alignment) ? b.alignment : null}
            data={alignments}
            error={alignmentError}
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
    </div>
  )
}
