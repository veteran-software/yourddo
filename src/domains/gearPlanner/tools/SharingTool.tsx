import { keyedEntries } from '../../../shared/ui/keyedEntries'
import { useState } from 'react'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import SharingPanel from '../../../shared/layout/SharingPanel'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import type { GearPlannerEffectSource } from '../effects'
import type { GearOwner } from '../character'
import type { GearPlannerData } from '../gearPlanner.types'
import {
  type PersistedGearPlannerStateV1,
  GEAR_PLANNER_EXPORT_FILENAME,
  importGearPlannerState,
  type GearPlannerRestoreIssue
} from '../plannerStorage'
import type { GearPlannerSetState } from '../sets'
import { activeGearPlannerSetup, type GearPlannerSetupsState } from '../setups'
import { formatGearSetup, gearDiscordShare, gearPlannerPermalink } from '../sharing'

export function ImportDetails({ issues }: Readonly<{ issues?: readonly GearPlannerRestoreIssue[] }>) {
  if (!issues?.length) return null
  return (
    <details>
      <summary>Import details</summary>
      <Stack gap={2} mah='8rem' style={{ overflowY: 'auto' }}>
        {keyedEntries(issues).map(({ key, value: issue }) => (
          <Text key={key} size='xs'>
            {issue.message}
          </Text>
        ))}
      </Stack>
    </details>
  )
}

export default function SharingTool({
  state,
  backup,
  reviewReplacement,
  effects,
  ownerSets,
  data,
  essenceData,
  onRestore
}: Readonly<{
  state: GearPlannerSetupsState
  backup: () => PersistedGearPlannerStateV1
  reviewReplacement: () => { raw: string | null; snapshot: PersistedGearPlannerStateV1 }
  effects: readonly GearPlannerEffectSource[]
  ownerSets: Partial<Record<GearOwner, GearPlannerSetState>>
  data: GearPlannerData
  essenceData: EssenceCraftingData
  onRestore: (state: GearPlannerSetupsState, review: ReturnType<typeof reviewReplacement>) => Promise<void>
}>) {
  const [pending, setPending] = useState<
    (ReturnType<typeof importGearPlannerState> & { review: ReturnType<typeof reviewReplacement> }) | null
  >(null)
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState('')
  async function restore(review: NonNullable<typeof pending>) {
    setRestoring(true)
    try {
      await onRestore(review.state, review.review)
      setPending(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not restore the backup.')
    } finally {
      setRestoring(false)
    }
  }
  const setup = activeGearPlannerSetup(state)
  const permalink = gearPlannerPermalink(setup, window.location.href)
  const discord = gearDiscordShare(setup, effects, ownerSets, permalink)
  return (
    <>
      <SharingPanel
        permalink={permalink}
        discord={discord.full}
        discordMessages={discord.messages}
        forum={formatGearSetup(setup, effects, ownerSets, 'Forum BBCode', permalink)}
        shareHint={`Share “${setup.name}”. Opening the link adds this setup to the recipient’s planner.${discord.full.length > 2000 ? ' Copy the permalink separately or download the complete Markdown file.' : ''}`}
        preview
        downloads={{ discord: 'gear-setup.md', forum: 'gear-setup.bbcode.txt' }}
        jsonExport={{
          filename: GEAR_PLANNER_EXPORT_FILENAME,
          hint: 'Back up all of your setups in one file.',
          text: () => JSON.stringify(backup(), null, 2)
        }}
        jsonImport={{
          label: 'Paste Gear Planner JSON',
          button: 'Review backup',
          hint: 'Importing a v2 or legacy save replaces all current setups.',
          load: (text) => {
            const restored = importGearPlannerState(text, data, essenceData)
            setError('')
            setPending({ ...restored, review: reviewReplacement() })
            return 'Backup file validated.'
          }
        }}
      />
      <Modal
        opened={pending !== null}
        title='Replace current setups?'
        centered
        onClose={() => {
          if (!restoring) setPending(null)
        }}
      >
        {pending && (
          <Stack>
            <Text>
              The backup contains {pending.state.setups.length} {pending.state.setups.length === 1 ? 'setup' : 'setups'}
              . Restoring it replaces all {pending.review.snapshot.setups.length} current{' '}
              {pending.review.snapshot.setups.length === 1 ? 'setup' : 'setups'}.
            </Text>
            {error && (
              <Text role='alert' c='red'>
                {error}
              </Text>
            )}
            <ImportDetails issues={pending.issues} />
            <Group justify='flex-end'>
              <Button
                variant='default'
                disabled={restoring}
                data-autofocus
                onClick={() => {
                  setPending(null)
                }}
              >
                Cancel
              </Button>
              <Button color='red' loading={restoring} onClick={() => void restore(pending)}>
                Replace setups
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </>
  )
}
