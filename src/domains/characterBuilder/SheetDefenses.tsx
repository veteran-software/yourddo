import { Accordion, ActionIcon, Checkbox, Group, SimpleGrid, Stack, Text } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import { StatBreakdown } from './StatBreakdown'
import { Amount } from './controls'
import { abilityModifier, castingAbilities, hasKiPool } from './coreStats'
import { useMemo, useState } from 'react'
import type { Catalog } from './catalog'
import type { Build } from './model'
import type { Sheet } from './sheet'
import { snapshotSheet } from '../gearPlanner/characterImport'
import { combinedLoadoutEffects } from '../gearPlanner/importedCharacter'
import { aggregateEffectSummary } from '../gearPlanner/effects'
import { createEmptyGearPlannerEquipment } from '../gearPlanner/planner'
import styles from './builder.module.css'

export function SheetDefenses({
  build,
  sheet,
  data,
  update
}: Readonly<{
  build: Build
  sheet: Sheet
  data: Catalog
  update: (b: Partial<Build>) => void
}>) {
  const [detail, setDetail] = useState<string | null>(null)
  const snapshot = useMemo(() => snapshotSheet(1, build, sheet.level, data, sheet), [build, data, sheet])
  const totals = useMemo(
    () =>
      new Map(
        aggregateEffectSummary(
          combinedLoadoutEffects([], snapshot, createEmptyGearPlannerEquipment(), 'Character')
        ).map((s) => [s.name, s])
      ),
    [snapshot]
  )
  const labels = [
    'Maximum Hit Points',
    'Maximum Spell Points',
    'Maximum Ki',
    'Armor Class',
    'Blocking Armor Bonus',
    'Save: Fortitude',
    'Save: Reflex',
    'Save: Will'
  ]
  if (totals.has('Temporary Spell Points')) labels.splice(2, 0, 'Temporary Spell Points')
  function displayedTotal(name: string) {
    const stat = totals.get(name)
    const missing = stat?.groups.flatMap(g => g.entries).find(entry => entry.missingInput)
    if (missing?.missingInput) return missing.missingInput
    if (name === 'Maximum Ki' && !hasKiPool(snapshot.core)) return 'No Ki pool'
    return stat?.total ?? 0
  }
  const rows = detail
    ? (totals.get(detail)?.groups.flatMap((g) =>
        g.entries
          .filter((e) => e.isEffective)
          .map((e) => {
            const [name, ...context] = (e.characterSource ?? e.itemName ?? e.effect.name).split(' · ')
            return { name, detail: context.join(' · '), amount: e.missingInput ? '—' : e.effect.modifier }
          })
      ) ?? [])
    : []
  return (
    <Stack gap='xs'>
      <div className={styles.lines}>
        {labels.map((name) => {
          return (
            <div key={name}>
              <span>{name.startsWith('Save: ') ? name.slice(6) + ' save' : name}</span>
              <Group gap={4} wrap='nowrap'>
                <b>{displayedTotal(name)}</b>
                <ActionIcon
                  variant='subtle'
                  color='gray'
                  size='sm'
                  aria-label={'Show calculation for ' + name}
                  onClick={() => {
                    setDetail(name)
                  }}
                >
                  <IconInfoCircle size={16} />
                </ActionIcon>
              </Group>
            </div>
          )
        })}
      </div>
      <StatBreakdown
        title={detail ?? undefined}
        close={() => {
          setDetail(null)
        }}
        closeLabel='Close calculation'
        totalLabel='Character total'
        total={detail ? displayedTotal(detail) : ''}
        rows={rows}
        empty='No points contributed.'
      >
        {detail === 'Armor Class' && (
          <Text className={styles.statNote} size='xs'>
            Armor Class before equipment.
          </Text>
        )}
        {detail === 'Maximum Spell Points' &&
          [...sheet.classes.keys()].map((id) => {
            const cls = data.classes.get(id)
            if (!cls?.spellcasting) return null
            const choices = castingAbilities(cls.spellcasting, 'dc')
            if (!choices.length) return null
            const best = choices.reduce(
              (a, b) => ((totals.get(b)?.total ?? 0) > (totals.get(a)?.total ?? 0) ? b : a),
              choices[0]
            )
            return (
              <Text key={id} className={styles.statNote} size='xs'>
                {cls.name} spell DC ability · {best} (
                {abilityModifier(
                  totals.get(best)?.total ?? 10,
                  data.sheetRules.abilityScorePointsPerModifier,
                  data.sheetRules.abilityModifierOffset
                )}
                )
              </Text>
            )
          })}
      </StatBreakdown>
      <Accordion variant='contained'>
        <Accordion.Item value='conditions'>
          <Accordion.Control>Combat conditions</Accordion.Control>
          <Accordion.Panel>
            <Stack gap='sm'>
              <Checkbox
                label='Actively blocking'
                checked={!!build.activelyBlocking}
                onChange={(e) => {
                  update({ activelyBlocking: e.currentTarget.checked })
                }}
              />
              <Checkbox
                label='In Reaper difficulty'
                checked={!!build.inReaper}
                onChange={(e) => {
                  update({ inReaper: e.currentTarget.checked })
                }}
              />
              <Checkbox
                label='Denied Dexterity bonus to AC'
                checked={!!build.deniedDexterity}
                onChange={(e) => {
                  update({ deniedDexterity: e.currentTarget.checked })
                }}
              />
              <Checkbox
                label='Uncentered'
                checked={!!build.uncentered}
                onChange={(e) => {
                  update({ uncentered: e.currentTarget.checked })
                }}
              />
              <SimpleGrid cols={2}>
                {(
                  [
                    ['negativeLevels', 'Negative levels', '0'],
                    ['loadDexCap', 'Load Dexterity cap', 'Unrestricted'],
                    ...(snapshot.core?.bodyCap !== undefined
                      ? [['bodyArmorBonus', 'Body armor contribution', 'Enter armor bonus']]
                      : [])
                  ] as [keyof Pick<Build, 'negativeLevels' | 'loadDexCap' | 'bodyArmorBonus'>, string, string][]
                ).map(([key, label, placeholder]) => (
                  <Amount
                    key={key}
                    label={label}
                    placeholder={placeholder}
                    value={build[key]}
                    change={(n) => {
                      update({ [key]: n })
                    }}
                  />
                ))}
              </SimpleGrid>
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </Stack>
  )
}
