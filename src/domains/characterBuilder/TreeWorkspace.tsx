import { Badge, Button, Checkbox, Group, Paper, Stack, Text } from '@mantine/core'
import { Amount } from './controls'
import { destinyUnlockCount } from './sheet'
import type { recommendDestinies } from './destinyRecommendations'
import type { Index } from './catalog'
import { maxUniversalTrees, type Build } from './model'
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
  recommendations,
  update,
  artStatus,
  ...controls
}: TreeControls & {
  kind: EnhancementGroup | 'epic-destiny'
  setGroup: (group: EnhancementGroup) => void
  visible: Index[]
  recommendations: ReturnType<typeof recommendDestinies> | null
  update: (patch: Partial<Build>) => void
  artStatus: string
}) {
  const { s, build, data } = controls
  const epic = kind === 'epic-destiny'
  const unlockLevel = data.destinyRules.fateBonusesMinimumCharacterLevel
  const limit = data.destinyRules.maxSlottedTrees
  const roster = [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny')
  const unlocked = destinyUnlockCount(build, data)
  const atLimit = visible.length >= limit
  function updateDestinies(ids: number[], totalUnlocked: number) {
    if (ids.length > limit) return
    update({
      unlockedDestinyCount: Math.max(totalUnlocked, ids.length),
      unlocks: [...build.unlocks.filter((id) => data.treeIndex.get(id)?.kind !== 'epic-destiny'), ...ids]
    })
  }
  return (
    <Stack gap='sm'>
      {epic ? (
        <Paper withBorder p='sm'>
          <Stack gap='sm'>
            <Group justify='space-between'>
              <Text fw={650} size='sm'>
                Destiny trees
              </Text>
              <Badge size='sm' variant='light'>
                {visible.length} / {limit} selected
              </Badge>
            </Group>
            <Checkbox.Group
              label='Select trees for this build'
              description={
                s.level < unlockLevel
                  ? 'Training opens at level ' + String(unlockLevel) + '.'
                  : 'Slot a selected tree to train ranks.'
              }
              value={visible.map((t) => String(t.id))}
              onChange={(ids) => {
                updateDestinies(ids.map(Number), unlocked)
              }}
            >
              <Group gap='sm' mt='xs'>
                {roster.map((t) => (
                  <Checkbox
                    key={t.id}
                    value={String(t.id)}
                    label={t.name}
                    disabled={atLimit && !visible.some((v) => v.id === t.id)}
                  />
                ))}
              </Group>
            </Checkbox.Group>
            <div className={styles.destinyUnlocks}>
              <Amount
                label='Total destinies unlocked for Fate Points'
                value={unlocked}
                max={roster.length}
                change={(v) => {
                  updateDestinies(
                    visible.map((t) => t.id),
                    v ?? 0
                  )
                }}
              />
            </div>
            <section aria-label='Recommended destinies'>
              <Text fw={650} size='sm'>
                Recommended for this build
              </Text>
              {recommendations?.length ? (
                <>
                  <Text c='dimmed' size='xs'>
                    Based on planned class levels, chosen feats, and heroic enhancements.
                  </Text>
                  <ol className={styles.destinyMatches}>
                    {recommendations.map((t) => (
                      <li key={t.id}>
                        <strong>{t.name}</strong>
                        <small>{t.reason}</small>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <Text c='dimmed' size='xs'>
                  {recommendations === null
                    ? 'Checking destiny bonuses…'
                    : 'Plan a class, feat, or heroic enhancement to see matching trees.'}
                </Text>
              )}
            </section>
          </Stack>
        </Paper>
      ) : (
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
      )}
      {kind === 'universal' && (
        <Paper withBorder p='sm' component='section' aria-label='Universal tree selection'>
          <Group justify='space-between' mb={4}>
            <Text fw={650} size='sm'>
              Universal trees
            </Text>
            <Badge size='sm' variant='light'>
              {s.universalTrees.size} / {maxUniversalTrees}
            </Badge>
          </Group>
          <Text size='xs' c='dimmed' mb='xs'>
            Choose up to three trees this character can access.
          </Text>
          <div className={styles.universalChoices}>
            {[...data.treeIndex.values()]
              .filter((t) => t.kind === 'universal')
              .map((t) => {
                const selected = s.universalTrees.has(t.id)
                return (
                  <Checkbox
                    key={t.id}
                    label={t.name}
                    checked={selected}
                    disabled={!selected && s.universalTrees.size >= maxUniversalTrees}
                    onChange={() => {
                      update({
                        universalTrees: selected
                          ? [...s.universalTrees].filter((id) => id !== t.id)
                          : [...s.universalTrees, t.id]
                      })
                    }}
                  />
                )
              })}
          </div>
        </Paper>
      )}
      {visible.length > 0 ? (
        <>
          {(!epic || s.level >= unlockLevel) && (
            <Text size='xs' c='dimmed'>
              Hover or focus an icon for details. Click to train, or right-click or press Delete to untrain. On touch
              screens, tap an icon to inspect it.
            </Text>
          )}
          {artStatus && (
            <Text size='xs' c='dimmed'>
              {artStatus}
            </Text>
          )}
          <div className={styles.treeBoards}>
            {visible.map((entry) => {
              const tree = data.trees.get(entry.id)
              return tree ? (
                <TreePanel key={entry.id} tree={tree} {...controls} />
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
            ? 'Check a destiny to see its tree.'
            : kind === 'race'
              ? 'Choose a race in Creation to see its enhancement tree.'
              : kind === 'class'
                ? 'Train a class at this level or earlier to see its enhancement trees.'
                : 'Selected universal trees appear here.'}
        </Text>
      )}
    </Stack>
  )
}
