import {
  Accordion,
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { useLocalStorage } from '@mantine/hooks'
import { IconArrowRight, IconFlag, IconPlus, IconX } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import { allGearPlannerSlots, type GearPlannerData } from '../gearPlanner.types'
import { milestoneItemLevel, milestoneOwner, milestoneStorageKey, readMilestones, validLevel, type Milestone } from '../levelMilestones'
import { enabledOwners } from '../character'
import { comparisonRows, loadoutSnapshot } from '../loadoutComparison'
import { parsePersistedGearPlannerState, restorePersistedGearPlannerState, serializeGearPlannerState } from '../plannerStorage'
import { activeGearPlannerSetup, gearPlannerMaximumLevel, gearPlannerMinimumLevel, type GearPlannerSetup } from '../setups'

function captureGear(setup: GearPlannerSetup) {
  return serializeGearPlannerState({
    activeSetupId: setup.id,
    setups: [{ ...setup, importedCharacter: undefined, troveServer: undefined }]
  })
}

function restoreGear(snapshot: unknown, data: GearPlannerData, essence: EssenceCraftingData) {
  try {
    const saved = parsePersistedGearPlannerState(snapshot, data)
    const { state, issues } = restorePersistedGearPlannerState(saved, data, essence)
    return { setup: activeGearPlannerSetup(state), issues: issues.map(({ message }) => message) }
  } catch {
    return { setup: undefined, issues: ['The saved snapshot could not be read.'] }
  }
}

function equipmentChange(before: string, after: string) {
  if (before === '—') return after
  if (after === '—') return 'Unequip ' + before
  return before + ' → ' + after
}

export default function LevelMilestonesTool({
  setups,
  activeSetup,
  data,
  essence,
  onApply
}: Readonly<{
  setups: readonly GearPlannerSetup[]
  activeSetup: GearPlannerSetup
  data: GearPlannerData
  essence: EssenceCraftingData
  onApply: (setup: GearPlannerSetup, level: number) => void
}>) {
  const [milestones, setMilestones] = useLocalStorage<Milestone[]>({
    key: milestoneStorageKey,
    defaultValue: [],
    deserialize: readMilestones
  })
  const [draftLevel, setDraftLevel] = useState<number | string>('')
  useEffect(() => {
    if (!milestones.some((entry) => entry.snapshot === undefined && setups.some((setup) => setup.id === entry.setupId))) return
    setMilestones((current) => current.map((entry) => {
      if (entry.snapshot !== undefined) return entry
      const source = setups.find((setup) => setup.id === entry.setupId)
      return source ? { ...entry, snapshot: captureGear(source), shared: true } : entry
    }))
  }, [milestones, setups, setMilestones])

  const steps = useMemo(() => {
    const visible = new Map<number, Milestone>()
    for (const entry of milestones) {
      const owner = milestoneOwner(entry)
      if (owner === activeSetup.id || (owner === undefined && !visible.has(entry.level))) {
        visible.set(entry.level, entry)
      }
    }
    return [...visible.values()].sort((a, b) => a.level - b.level).map((milestone) => {
      const { setup, issues } = milestone.snapshot === undefined
        ? { setup: undefined, issues: ['The setup linked to this milestone is unavailable.'] }
        : restoreGear(milestone.snapshot, data, essence)
      const gear: ReturnType<typeof loadoutSnapshot>['Gear'] = new Map()
      if (setup) {
        const character = { ...setup.character, classes: activeSetup.character.classes }
        for (const owner of enabledOwners(character.classes)) {
          for (const [key, value] of loadoutSnapshot({ ...setup, character }, owner, data, essence).Gear) {
            gear.set(key, value)
          }
        }
      }
      return { milestone, setup, issues, gear }
    })
  }, [milestones, activeSetup.id, activeSetup.character.classes, data, essence])
  const existing = milestones.some((entry) => entry.level === draftLevel && milestoneOwner(entry) === activeSetup.id)

  return (
    <Stack gap='md' p='md'>
      <div>
        <Title order={3} size='h4'>
          Plan your gear by level
        </Title>
        <Text size='sm' c='dimmed' mt={4}>
          Save the current setup’s equipment and upgrades at each level. Apply a snapshot to switch gear.
        </Text>
      </div>
      <Paper p='sm' withBorder>
        <Stack gap='xs'>
          <NumberInput
            label='Character level'
            min={gearPlannerMinimumLevel}
            max={gearPlannerMaximumLevel}
            allowDecimal={false}
            value={draftLevel}
            onChange={setDraftLevel}
            error={existing ? 'A milestone already uses this level.' : undefined}
          />
          <Button
            leftSection={<IconPlus size={16} />}
            disabled={!validLevel(draftLevel) || existing}
            onClick={() => {
              if (!validLevel(draftLevel)) return
              const snapshot = captureGear(activeSetup)
              setMilestones((previous) =>
                previous.some((entry) => entry.level === draftLevel && milestoneOwner(entry) === activeSetup.id)
                  ? previous
                  : [...previous, { level: draftLevel, setupId: activeSetup.id, snapshot }]
              )
              setDraftLevel('')
            }}
          >
            Save gear snapshot
          </Button>
        </Stack>
      </Paper>
      {!steps.length && (
        <Text size='sm' c='dimmed'>
          Save a gear snapshot to start a progression.
        </Text>
      )}
      <Accordion multiple variant='contained'>
        {steps.map(({ milestone, setup, issues, gear }, index) => {
          const { level } = milestone
          const previous = steps.slice(0, index).findLast((step) => step.setup && step.issues.length === 0)
          const changes = comparisonRows(previous?.gear ?? new Map(), gear)
          const swaps = changes.filter(({ label, changed }) => !label.includes(' · ') && changed)
          const kept = changes.filter(({ label, changed }) => !label.includes(' · ') && !changed)
          const customization = changes.filter(({ label, changed }) => label.includes(' · ') && changed)
          const overLevel = setup
            ? allGearPlannerSlots.flatMap((slot) => {
                const item = setup.equipment[slot]
                if (!item || !gear.has(slot)) return []
                const minimum = milestoneItemLevel(setup, item)
                return minimum > level
                  ? [item.source.name + ' (ML ' + String(minimum) + ')']
                  : []
              })
            : []
          return (
            <Accordion.Item key={level} value={String(level)}>
              <Accordion.Control icon={<IconFlag size={17} aria-hidden />}>
                <Stack component='span' gap={3}>
                  <Text component='span' fw={650} size='sm'>
                    Level {level}
                    {milestone.shared && setup && ' · ' + setup.name}
                  </Text>
                  {setup && (
                    <Group component='span' gap={5}>
                      <Badge size='xs' variant='light'>
                        {swaps.length} {previous ? 'slot changes' : 'items to prepare'}
                      </Badge>
                      {kept.length > 0 && (
                        <Badge size='xs' color='teal' variant='light'>
                          {kept.length} to keep
                        </Badge>
                      )}
                    </Group>
                  )}
                </Stack>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap='sm'>
                  {overLevel.length > 0 && (
                    <Alert color='yellow' title='Above this milestone’s level'>
                      {overLevel.join(' · ')}
                    </Alert>
                  )}
                  {issues.length > 0 && (
                    <Alert color='yellow' title='Snapshot unavailable'>
                      {issues.map((issue, issueIndex) => (
                        <Text key={issueIndex} size='sm'>
                          {issue}
                        </Text>
                      ))}
                    </Alert>
                  )}
                  {setup && (
                    <>
                      {swaps.length > 0 && (
                        <Stack gap={5}>
                          <Text size='xs' fw={650}>
                            {previous ? 'Prepare these swaps' : 'Prepare this gear'}
                          </Text>
                          {swaps.map(({ label, before, after }) => (
                            <div key={label}>
                              <Text size='xs' c='dimmed'>
                                {label}
                              </Text>
                              <Text size='sm'>{equipmentChange(before, after)}</Text>
                            </div>
                          ))}
                        </Stack>
                      )}
                      {customization.length > 0 && (
                        <details>
                          <Text component='summary' size='xs'>
                            Augment and upgrade changes ({customization.length})
                          </Text>
                          {customization.map(({ label, before, after }) => (
                            <Text size='xs' key={label}>
                              {label} · {before} → {after}
                            </Text>
                          ))}
                        </details>
                      )}
                      {kept.length > 0 && (
                        <details>
                          <Text component='summary' size='xs'>
                            Gear to keep ({kept.length})
                          </Text>
                          {kept.map(({ label, after }) => (
                            <Text size='xs' key={label}>
                              {label} · {after}
                            </Text>
                          ))}
                        </details>
                      )}
                      {changes.length === 0 && (
                        <Text size='sm' c='dimmed'>
                          {previous ? 'No gear changes at this level.' : 'No equipment saved at this level.'}
                        </Text>
                      )}
                    </>
                  )}
                  <Group justify='space-between'>
                    {setup && (
                      <Button
                        size='compact-xs'
                        variant='light'
                        rightSection={<IconArrowRight size={13} />}
                        disabled={issues.length > 0}
                        onClick={() => {
                          onApply(setup, level)
                        }}
                      >
                        Apply snapshot
                      </Button>
                    )}
                    <ActionIcon
                      variant='subtle'
                      color='gray'
                      aria-label={'Remove level ' + String(level) + ' milestone'}
                      onClick={() => {
                        setMilestones((current) => current.filter((entry) =>
                          entry.level !== level || milestoneOwner(entry) !== milestoneOwner(milestone)
                        ))
                      }}
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  </Group>
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          )
        })}
      </Accordion>
    </Stack>
  )
}
