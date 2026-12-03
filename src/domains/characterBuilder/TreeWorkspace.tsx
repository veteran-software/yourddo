import { useState } from 'react'
import { Alert, Modal, Badge, Button, Group, Paper, Stack, Text } from '@mantine/core'
import { destinyUnlockCount, treeProblem } from './sheet'
import type { Index } from './catalog'
import { Amount } from './controls'
import { reaperUnlockLevel, maxUniversalTrees, type Build } from './model'
import { TreePanel, type TreeControls } from './TreePanel'
import styles from './builder.module.css'

const groups = [
  ['race', 'Racial'],
  ['class', 'Class'],
  ['universal', 'Universal']
] as const
export type EnhancementGroup = (typeof groups)[number][0]
export function TreeWorkspace({
  kind,
  setGroup,
  visible,
  treeOptions,
  update,
  artStatus,
  ...controls
}: TreeControls & {
  kind: EnhancementGroup | 'epic-destiny' | 'reaper'
  setGroup: (group: EnhancementGroup) => void
  visible: Index[]
  treeOptions: Index[]
  update: (patch: Partial<Build>) => void
  artStatus: string
}) {
  const { s, build, data, plan } = controls
  const reaper = kind === 'reaper'
  const epic = kind === 'epic-destiny'
  const unlockLevel = data.destinyRules.fateBonusesMinimumCharacterLevel
  const limit = data.destinyRules.maxSlottedTrees
  const roster = [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny')
  const unlocked = destinyUnlockCount(build, data)
  const category = epic ? 'Epic destiny' : kind === 'universal' ? 'Universal' : 'Class'
  const universal = kind === 'universal'
  const savedSlots = epic
    ? (build.destinySlots ?? visible.map((t) => t.id))
    : (build.universalTrees ?? [...s.universalTrees])
  const slots =
    universal || epic
      ? Array.from({ length: epic ? limit : maxUniversalTrees }, (_, i) => savedSlots[i] ?? null)
      : s.classTrees
  const panels = universal || epic ? slots.map((id) => data.treeIndex.get(id ?? -1)) : visible
  const options = epic ? roster : treeOptions
  function destinySelection(next: (number | null)[], totalUnlocked: number) {
    const ids = next.filter((id) => id !== null)
    return {
      destinySlots: next,
      unlockedDestinyCount: Math.max(totalUnlocked, ids.length),
      unlocks: [...build.unlocks.filter((id) => data.treeIndex.get(id)?.kind !== 'epic-destiny'), ...ids]
    }
  }
  const [swap, setSwap] = useState<{ from: Index; to?: Index; error?: string } | null>(null)
  function changeSlot(slot: number, to?: Index, confirmed = false) {
    const from = panels[slot]
    if (from?.id === to?.id || (to && slots.includes(to.id))) return
    if (
      from &&
      !confirmed &&
      build.levels.some((l) => l.decisions.some((d) => d.kind === 'rank' && d.tree === from.id))
    ) {
      setSwap({ from, to })
      return
    }
    const next = slots.map((id, i) => (i === slot ? (to?.id ?? null) : id))
    const selection = epic
      ? destinySelection(next, unlocked)
      : universal
        ? { universalTrees: next }
        : { classTrees: next.filter((id) => id !== null) }
    if (!from) update(selection)
    else {
      const error = controls.resetTree(from.id, selection)
      setSwap(error ? { from, to, error } : null)
    }
  }
  function treeSelector(slot: number) {
    const current = panels[slot]
    const choices = current && !options.some((t) => t.id === current.id) ? [current, ...options] : options
    return (
      <select
        aria-label={category + ' tree slot ' + String(slot + 1)}
        className={styles.treeSelect}
        value={current?.id ?? ''}
        onChange={(event) => {
          const id = Number(event.currentTarget.value)
          changeSlot(
            slot,
            options.find((t) => t.id === id)
          )
        }}
      >
        {(universal || epic) && <option value=''>{current ? 'Clear slot' : 'Choose a tree…'}</option>}
        {choices.map((t) => {
          const tree = data.trees.get(t.id)
          const taken = slots.includes(t.id) && t.id !== current?.id
          const reason =
            !epic && tree && treeProblem(tree, s, build, build.raceId ?? undefined, data, current?.id ?? null)
          return (
            <option key={t.id} value={t.id} disabled={t.id !== current?.id && (taken || (!epic && !tree) || !!reason)}>
              {t.name}
              {taken
                ? ' · slot ' + String(slots.indexOf(t.id) + 1)
                : reason && t.id !== current?.id
                  ? ' · ' + reason
                  : ''}
            </option>
          )
        })}
      </select>
    )
  }
  const tierFiveTree = !reaper && s.tierFive[epic ? 'destiny' : 'heroic']
  return (
    <Stack gap='sm'>
      {reaper ? (
        <Group align='flex-end' gap='sm'>
          <Amount
            label='Total earned Reaper Points'
            value={build.reaperPoints}
            change={(value) => {
              update({ reaperPoints: value ?? 0 })
            }}
          />
          <Text size='xs' c='dimmed'>
            {s.level < reaperUnlockLevel
              ? 'Reaper Points unlock at level ' + String(reaperUnlockLevel) + '.'
              : 'One pool shared by all three trees.'}
          </Text>
          <Badge ml='auto' variant='light'>
            {Math.min(s.pools['Reaper Points'], plan.pools['Reaper Points'])} RP available
          </Badge>
        </Group>
      ) : epic ? (
        <Group justify='space-between' gap={6}>
          <Text size='xs' c='dimmed'>
            Slot a selected destiny to train ranks.
          </Text>
          <Badge ml='auto' variant='light'>
            {s.pools['Destiny Points']}/{s.destinyPointBudget} DP
          </Badge>
        </Group>
      ) : (
        <Group justify='space-between' gap={6}>
          <Group gap={4} role='group' aria-label='Enhancement trees'>
            {groups.map(([value, name]) => (
              <Button
                key={value}
                size='xs'
                variant={kind === value ? 'filled' : 'default'}
                aria-pressed={kind === value}
                onClick={() => {
                  setGroup(value)
                }}
              >
                {name}
              </Button>
            ))}
          </Group>
          <Group gap={4} ml='auto' aria-label='Available enhancement points'>
            {kind === 'race' && <Badge variant='light'>{s.pools['Racial AP']} racial AP</Badge>}
            {universal && <Badge variant='light'>{s.pools['Universal AP']} universal AP</Badge>}
            <Badge variant='light'>
              {s.pools['Ordinary AP']}/{s.ordinarySpent + s.pools['Ordinary AP']} AP
            </Badge>
          </Group>
        </Group>
      )}
      {panels.length > 0 ? (
        <>
          {(!epic || s.level >= unlockLevel) && (
            <Text size='xs' c='dimmed'>
              Hover or focus an icon for details. Click to train, or right-click or press Delete to untrain. On touch
              screens, tap an icon to inspect it.
            </Text>
          )}
          {(kind === 'class' || universal || tierFiveTree) && (
            <Text size='xs' fw={600}>
              {tierFiveTree
                ? 'Tier 5 · ' + tierFiveTree.name
                : 'Choose one heroic enhancement tree for Tier 5. Tiers 1–4 can be trained across trees.'}
            </Text>
          )}
          {artStatus && (
            <Text size='xs' c='dimmed'>
              {artStatus}
            </Text>
          )}
          <div className={styles.treeBoards}>
            {panels.map((entry, slot) => {
              if (!entry)
                return (
                  <label className={styles.emptyTreeSlot} key={'slot-' + String(slot)}>
                    {category} {slot + 1}
                    {treeSelector(slot)}
                  </label>
                )
              const tree = data.trees.get(entry.id)
              return tree ? (
                <TreePanel
                  key={entry.id}
                  tree={tree}
                  {...controls}
                  selector={kind === 'class' || universal || epic ? treeSelector(slot) : undefined}
                />
              ) : (
                <Paper key={entry.id} withBorder p='sm' role='status'>
                  Loading {entry.name}…
                </Paper>
              )
            })}
          </div>
        </>
      ) : (
        <Text size='sm' c='dimmed'>
          {epic
            ? 'Choose a destiny to see its tree.'
            : kind === 'race'
              ? 'Choose a race in Creation to see its enhancement tree.'
              : kind === 'class'
                ? 'Train a class at this level or earlier to see its enhancement trees.'
                : 'Selected universal trees appear here.'}
        </Text>
      )}
      {swap && (
        <Modal
          opened
          centered
          size='sm'
          title={
            (swap.to ? 'Replace ' : 'Clear ') + (epic ? 'destiny?' : universal ? 'universal tree?' : 'class tree?')
          }
          onClose={() => {
            setSwap(null)
          }}
        >
          <Stack>
            <Text size='sm'>
              This resets <strong>{swap.from.name}</strong> across all levels and refunds{' '}
              <strong>
                {plan.spent.get(swap.from.id) ?? 0} {epic ? 'DP' : 'AP'}
              </strong>
              .{' '}
              {swap.to ? (
                <>
                  The slot will switch to <strong>{swap.to.name}</strong>.
                </>
              ) : (
                'The slot will be empty.'
              )}
            </Text>
            {swap.error && (
              <Alert color='red' role='alert'>
                {swap.error}
              </Alert>
            )}
            <Group justify='flex-end'>
              <Button
                variant='default'
                data-autofocus
                onClick={() => {
                  setSwap(null)
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  changeSlot(slots.indexOf(swap.from.id), swap.to, true)
                }}
              >
                {swap.to ? 'Refund and switch' : 'Refund and clear'}
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  )
}
