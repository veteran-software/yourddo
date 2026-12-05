import { Alert, Badge, Button, Group, Modal, Paper, Select, Stack, Text, Title } from '@mantine/core'
import { IconGitBranch } from '@tabler/icons-react'
import { TreeTooltipContent } from './TreeTooltipContent'
import { TreeChoicePicker } from './TreeChoicePicker'
import { TreeLinks } from './TreeLinks'
import { TreeNodeInfo } from './TreeNodeInfo'
import { type ReactNode, useContext, useRef, useState } from 'react'
import { rankCost, treeCurrency, type Catalog, type Tree } from './catalog'
import type { Build, Decision, Pool, TreeSelection } from './model'
import { destinyLevelProblem, rankPurchase, type Sheet } from './sheet'
import { CharacterIcons } from './iconContext'
import { BuilderInfoModal } from './BuilderInfoModal'
import { BuilderTooltip } from './BuilderTooltip'
import { GameIcon } from './artwork'
import styles from './builder.module.css'
export interface TreeControls {
  build: Build
  data: Catalog
  s: Sheet
  plan: Sheet
  remove: (d: Decision, target: HTMLElement) => void
  resetTree: (treeId: number, selection?: TreeSelection) => string | undefined
  add: (d: Decision) => void
}
function treePools(kind: Tree['kind']): Pool[] {
  switch (kind) {
    case 'reaper':
      return ['Reaper Points']
    case 'epic-destiny':
      return ['Destiny Points']
    case 'race':
      return ['Ordinary AP', 'Racial AP']
    case 'universal':
      return ['Ordinary AP', 'Universal AP']
    default:
      return ['Ordinary AP']
  }
}

function tierLabel(tier: number, kind: Tree['kind']) {
  if (tier) return 'T' + String(tier)
  if (kind === 'reaper') return 'Reaper cores'
  if (kind === 'epic-destiny') return 'Core destinies'
  return 'Core enhancements'
}

export function TreePanel({
  data,
  build,
  s,
  plan,
  tree,
  remove,
  add,
  resetTree,
  selector
}: Readonly<TreeControls & { tree: Tree; selector?: ReactNode }>) {
  const [location, setLocation] = useState<number | null>(null)
  const [choosing, setChoosing] = useState<'details' | 'choices' | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetError, setResetError] = useState('')
  const background = useContext(CharacterIcons)?.backgrounds.get(tree.backgroundIconId ?? -1)
  const touch = useRef(false)
  const [pool, setPool] = useState<Pool>('Ordinary AP')
  const node = tree.nodes.find((n) => n.location === location)
  const epic = tree.kind === 'epic-destiny'
  const pools = treePools(tree.kind)
  const currency = pools.includes(pool) ? pool : pools[0]
  const nodes = tree.nodes.map((n) => {
    const trained = s.ranks.get(String(tree.id) + '/' + String(n.location))
    const count = trained?.rank ?? 0
    const next = n.ranks.find((r) => r.rank === count + 1)?.choices ?? []
    const continuation =
      trained && n.ranks.some((r) => r.choices.length > 1)
        ? next.filter((choice) => choice.prerequisites?.allOfFeatIds?.includes(trained.choice))
        : next
    const choices = continuation.map((choice) => {
      const purchase = {
        kind: 'rank' as const,
        tree: tree.id,
        location: n.location,
        rank: count + 1,
        choice: choice.id,
        pool: currency
      }
      const result = rankPurchase(purchase, s, build, data)
      let reason = typeof result === 'string' ? result : undefined
      if (typeof result !== 'string') {
        const finalRank = plan.ranks.get(result.key)?.rank ?? 0
        if (finalRank > count) reason = 'This rank is already planned at a later level.'
        else if (tree.kind === 'reaper' && result.cost > plan.pools['Reaper Points'])
          reason = 'Reaper Points are reserved for later levels.'
      }
      return { choice, purchase, reason }
    })
    const locked = choices.length ? choices.every((c) => c.reason) : true
    const reason = locked ? (choices[0]?.reason ?? 'All recorded ranks purchased') : undefined
    const maxRank = trained && choices.length === 0 ? count : n.ranks.length
    return { node: n, count, maxRank, trained, choices, reason }
  })
  const selectedNode = nodes.find((n) => n.node === node)
  const trainedChoice = selectedNode?.trained && s.sources.get(selectedNode.trained.choice)?.feature
  const choices = selectedNode?.choices ?? []
  const tiers = [...new Set(nodes.map((entry) => entry.node.tier))].sort((a, b) => b - a)
  const rankOptions = choices.map(({ choice: c, purchase, reason }) => {
    return (
      <div key={c.id}>
        {(c.name !== node?.name || c.abilityType) && (
          <Text fw={650}>
            {[c.name !== node?.name ? c.name : undefined, c.abilityType?.replace(/([a-z])([A-Z])/g, '$1 $2')]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
        {node && (
          <Stack gap={4} fz='sm'>
            <TreeNodeInfo data={data} tree={tree} node={node} choice={c} rank={purchase.rank} />
          </Stack>
        )}
        {reason !== undefined && (
          <Text size='xs' c='dimmed' mt='xs'>
            {reason}
          </Text>
        )}
        <Button
          mt='xs'
          variant='light'
          disabled={!!reason}
          aria-label={'Train ' + c.name + ' rank ' + String(purchase.rank)}
          onClick={() => {
            setChoosing(null)
            add(purchase)
          }}
        >
          Train rank {purchase.rank} · {rankCost(tree, c)} {currency}
        </Button>
      </div>
    )
  })
  const untrain = selectedNode?.trained && (
    <Button
      variant='subtle'
      size='compact-sm'
      color='gray'
      onClick={(event) => {
        if (selectedNode.trained) remove(selectedNode.trained, event.currentTarget)
      }}
    >
      Untrain rank {selectedNode.count}
    </Button>
  )
  const details = node && (
    <>
      {choices.length === 0 && trainedChoice && (
        <Stack gap={4} fz='sm'>
          {trainedChoice.name !== node.name && <strong>{trainedChoice.name}</strong>}
          <TreeNodeInfo data={data} tree={tree} node={node} choice={trainedChoice} rank={selectedNode.count} />
        </Stack>
      )}
      {rankOptions}
      {untrain}
    </>
  )
  const heading = (
    <Group justify='space-between' wrap='nowrap' className={styles.treeHeading}>
      {selector ?? (
        <Title order={3} size='h5'>
          <GameIcon id={tree.iconId} size={22} />
          {tree.name}
        </Title>
      )}
      <Badge size='sm' variant='light'>
        {s.spent.get(tree.id) ?? 0} {treeCurrency(tree)}
      </Badge>
      <Button
        size='compact-xs'
        variant='default'
        disabled={!build.levels.some((l) => l.decisions.some((d) => d.kind === 'rank' && d.tree === tree.id))}
        onClick={() => {
          setResetError('')
          setConfirmReset(true)
        }}
      >
        Reset tree
      </Button>
    </Group>
  )
  return (
    <Paper component='section' aria-label={tree.name} withBorder className={styles.treeCard}>
      <div className={styles.tree} style={background ? { backgroundImage: 'url(' + background + ')' } : undefined}>
        <TreeLinks tree={tree} />
        {tiers.map((t) => {
          const row = nodes.filter((entry) => entry.node.tier === t)
          const columns = Math.max(5, ...row.map((entry) => entry.node.column))
          return (
            <div className={styles.tier} key={t} data-tier={t}>
              <strong>{tierLabel(t, tree.kind)}</strong>
              <fieldset
                aria-label={t ? 'Tier ' + String(t) : 'Core'}
                className={styles.tierRow}
                style={{
                  border: 0,
                  margin: 0,
                  padding: 0,
                  minWidth: 0,
                  gridTemplateColumns: 'repeat(' + String(columns) + ', minmax(0, var(--tree-icon-size)))'
                }}
              >
                {row.map(({ node: n, count, maxRank, trained, reason, choices: nextChoices }) => {
                  const locked = !!reason && (!trained || nextChoices.length > 0)
                  const owned = trained && s.sources.get(trained.choice)?.feature
                  const inspected = nextChoices.map((c) => c.choice)
                  if (!inspected.length && owned) inspected.push(owned)
                  const rank = nextChoices.length ? count + 1 : count
                  return (
                    <BuilderTooltip
                      rich
                      key={n.location}
                      disabled={!!choosing}
                      zIndex={290}
                      label={
                        <TreeTooltipContent
                          data={data}
                          tree={tree}
                          node={n}
                          features={inspected}
                          title={n.name}
                          icon={owned?.iconId ?? n.iconId}
                          rank={rank}
                          progress={String(count) + ' / ' + String(maxRank) + ' ranks trained'}
                          reason={reason}
                          complete={count > 0 && count === maxRank}
                        />
                      }
                    >
                      <button
                        type='button'
                        aria-label={n.name + ' ' + String(count) + ' / ' + String(maxRank)}
                        aria-disabled={locked || undefined}
                        onPointerDown={(event) => {
                          touch.current = event.pointerType === 'touch'
                        }}
                        data-trainable={!reason || undefined}
                        data-tier-five-locked={(t === 5 && locked) || undefined}
                        data-purchased={count > 0 || undefined}
                        aria-pressed={location === n.location}
                        onClick={() => {
                          if (touch.current) {
                            touch.current = false
                            setLocation(n.location)
                            setChoosing('details')
                            return
                          }
                          touch.current = false
                          if (locked) return
                          setLocation(n.location)
                          const eligibleChoices = nextChoices.filter((c) => !c.reason)
                          if (nextChoices.length === 1 && eligibleChoices.length === 1) add(eligibleChoices[0].purchase)
                          else if (eligibleChoices.length > 0) setChoosing('choices')
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault()
                          if (!touch.current && trained) remove(trained, event.currentTarget)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Delete' && trained) {
                            event.preventDefault()
                            remove(trained, event.currentTarget)
                          }
                        }}
                        style={{ gridColumn: n.column }}
                      >
                        <span className={styles.nodeIcon} data-tree-location={n.location}>
                          <GameIcon
                            id={owned?.iconId ?? n.iconId}
                            size={48}
                            fallback={<IconGitBranch size={36} aria-hidden />}
                          />
                        </span>
                        <small className={styles.nodeRank}>
                          {count}/{maxRank}
                        </small>
                      </button>
                    </BuilderTooltip>
                  )
                })}
              </fieldset>
            </div>
          )
        })}
      </div>
      {heading}
      {epic && s.level >= data.destinyRules.fateBonusesMinimumCharacterLevel && (
        <Group>
          <Button
            variant='light'
            disabled={
              !!destinyLevelProblem(s, data) ||
              s.slotted.has(tree.id) ||
              s.slotted.size >= data.destinyRules.maxSlottedTrees
            }
            onClick={() => {
              add({ kind: 'slotTree', tree: tree.id })
            }}
          >
            {s.slotted.has(tree.id) ? 'Destiny slotted' : 'Slot destiny'}
          </Button>
          <Text size='sm'>
            {s.slotted.size} / {data.destinyRules.maxSlottedTrees} trees
          </Text>
        </Group>
      )}
      {pools.length > 1 && (
        <Select
          label='Spend from'
          size='xs'
          data={pools}
          value={currency}
          onChange={(v) => {
            if (v) setPool(v)
          }}
        />
      )}

      {confirmReset && (
        <Modal
          opened
          onClose={() => {
            setConfirmReset(false)
          }}
          title={'Reset ' + tree.name + '?'}
          centered
          size='sm'
        >
          <Stack>
            <Text size='sm'>Refund all ranks in this tree across the entire build.</Text>
            {resetError && (
              <Alert color='red' role='alert'>
                {resetError}
              </Alert>
            )}
            <Group justify='flex-end'>
              <Button
                variant='default'
                data-autofocus
                onClick={() => {
                  setConfirmReset(false)
                }}
              >
                Cancel
              </Button>
              <Button
                color='red'
                onClick={() => {
                  const reason = resetTree(tree.id)
                  if (reason) setResetError(reason)
                  else {
                    setLocation(null)
                    setConfirmReset(false)
                  }
                }}
              >
                Reset tree
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
      {node && choosing && (
        <BuilderInfoModal
          close={() => {
            setChoosing(null)
          }}
          closeLabel='Close rank details'
          title={node.name + ' · Rank ' + String((selectedNode?.count ?? 0) + (choices.length ? 1 : 0))}
          context={tree.name + ' · ' + (node.tier ? 'Tier ' + String(node.tier) : 'Core')}
          art={<GameIcon id={node.iconId ?? tree.iconId} size={40} fallback={<IconGitBranch size={26} />} />}
        >
          {choosing === 'choices' && choices.length > 1 ? (
            <>
              <TreeChoicePicker
                data={data}
                tree={tree}
                node={node}
                choices={choices}
                onPick={(purchase) => {
                  setChoosing(null)
                  add(purchase)
                }}
              />
              {untrain}
            </>
          ) : (
            <Stack>{details}</Stack>
          )}
        </BuilderInfoModal>
      )}
    </Paper>
  )
}
