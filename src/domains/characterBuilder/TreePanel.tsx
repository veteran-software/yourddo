import { Alert, Badge, Button, Group, Modal, Paper, Select, Stack, Text, Title, Tooltip } from '@mantine/core'
import { IconGitBranch } from '@tabler/icons-react'
import { TreeLinks } from './TreeLinks'
import { TreeNodeInfo } from './TreeNodeInfo'
import { useRef, useState } from 'react'
import type { Catalog, Tree } from './catalog'
import type { Build, Decision, Pool } from './model'
import { rankPurchase, type Sheet } from './sheet'
import { GameIcon } from './artwork'
import styles from './builder.module.css'
export interface TreeControls {
  build: Build
  data: Catalog
  s: Sheet
  remove: (d: Decision, target: HTMLElement) => void
  add: (d: Decision) => void
}
export function TreePanel({ data, build, s, tree, remove, add }: TreeControls & { tree: Tree }) {
  const [location, setLocation] = useState<number | null>(null)
  const [choosing, setChoosing] = useState(false)
  const touch = useRef(false)
  const [pool, setPool] = useState<Pool>('Ordinary AP')
  const node = tree.nodes.find((n) => n.location === location)
  const epic = tree.kind === 'epic-destiny'
  const pools: Pool[] = epic
    ? ['Destiny Points']
    : [
        'Ordinary AP',
        ...(tree.kind === 'race' ? ['Racial AP' as const] : []),
        ...(tree.kind === 'universal' ? ['Universal AP' as const] : [])
      ]
  const currency = pools.includes(pool) ? pool : pools[0]
  const nodes = tree.nodes.map((n) => {
    const trained = s.ranks.get(String(tree.id) + '/' + String(n.location))
    const count = trained?.rank ?? 0
    const next = n.ranks.find((r) => r.rank === count + 1)
    const choices = (next?.choices ?? []).map((choice) => {
      const purchase = {
        kind: 'rank' as const,
        tree: tree.id,
        location: n.location,
        rank: count + 1,
        choice: choice.id,
        pool: currency
      }
      const result = rankPurchase(purchase, s, build, data)
      return { choice, purchase, reason: typeof result === 'string' ? result : undefined }
    })
    const locked = choices.length ? choices.every((c) => c.reason) : true
    const reason = locked ? (choices[0]?.reason ?? 'All recorded ranks purchased') : undefined
    return { node: n, count, trained, choices, reason }
  })
  const selectedNode = nodes.find((n) => n.node === node)
  const trainedChoice = selectedNode?.trained && s.sources.get(selectedNode.trained.choice)?.feature
  const choices = selectedNode?.choices ?? []
  const tiers = [...new Set(nodes.map((entry) => entry.node.tier))].sort((a, b) => b - a)
  const rankOptions = choices.map(({ choice: c, purchase, reason }) => {
    return (
      <div key={c.id}>
        <Text fw={650}>
          {choices.length > 1 || c.name !== node?.name ? c.name : ''}
          {c.abilityType ? ' · ' + c.abilityType : ''}
        </Text>
        {node && (
          <Stack gap={4} fz='sm'>
            <TreeNodeInfo data={data} tree={tree} node={node} choice={c} rank={purchase.rank} />
          </Stack>
        )}
        {(reason !== undefined || currency === 'Ordinary AP') && (
          <Text size='xs' c='dimmed' mt='xs'>
            {reason ?? 'Heroic AP earning schedule unpublished'}
          </Text>
        )}
        <Button
          mt='xs'
          variant='light'
          disabled={!!reason}
          aria-label={'Train ' + c.name + ' rank ' + String(purchase.rank)}
          onClick={() => {
            setChoosing(false)
            add(purchase)
          }}
        >
          Train rank {purchase.rank} · {epic ? c.destinyPointCost : c.apCost} {currency}
        </Button>
      </div>
    )
  })
  const details = node && (
    <>
      {choices.length === 0 && trainedChoice && (
        <Stack gap={4} fz='sm'>
          <strong>{trainedChoice.name}</strong>
          <TreeNodeInfo data={data} tree={tree} node={node} choice={trainedChoice} rank={selectedNode.count} />
        </Stack>
      )}
      {rankOptions}
      {selectedNode?.trained && (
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
      )}
    </>
  )
  return (
    <Paper component='section' aria-label={tree.name} withBorder className={styles.treeCard}>
      <Group justify='space-between' wrap='nowrap' className={styles.treeHeading}>
        <Title order={3} size='h5'>
          <GameIcon id={tree.iconId} size={22} />
          {tree.name}
        </Title>
        <Badge size='sm' variant='light'>
          {s.spent.get(tree.id) ?? 0} {epic ? 'DP' : 'AP'}
        </Badge>
      </Group>
      {epic && s.level >= data.destinyRules.fateBonusesMinimumCharacterLevel && (
        <Group>
          <Button
            variant='light'
            disabled={s.slotted.has(tree.id) || s.slotted.size >= data.destinyRules.maxSlottedTrees}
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
          data={pools}
          value={currency}
          onChange={(v) => {
            if (v) setPool(v)
          }}
        />
      )}
      <div className={styles.tree}>
        <TreeLinks tree={tree} />
        {tiers.map((t) => {
          const row = nodes.filter((entry) => entry.node.tier === t)
          const columns = Math.max(5, ...row.map((entry) => entry.node.column))
          return (
            <div className={styles.tier} key={t}>
              <strong>{t ? 'Tier ' + String(t) : 'Core'}</strong>
              <div
                className={styles.tierRow}
                style={{ gridTemplateColumns: 'repeat(' + String(columns) + ', minmax(0, var(--tree-icon-size)))' }}
              >
                {row.map(({ node: n, count, trained, reason, choices: nextChoices }) => {
                  const locked = !!reason && !trained
                  const owned = trained && s.sources.get(trained.choice)?.feature
                  const inspected = nextChoices.length ? nextChoices.map((c) => c.choice) : owned ? [owned] : []
                  const rank = nextChoices.length ? count + 1 : count
                  return (
                    <Tooltip
                      key={n.location}
                      multiline
                      withArrow
                      interactive
                      openDelay={200}
                      disabled={choosing}
                      zIndex={290}
                      events={{ hover: true, focus: true, touch: false }}
                      classNames={{ tooltip: styles.nodeTooltip }}
                      label={
                        <>
                          <strong>{n.name}</strong>
                          <small>
                            {count} / {n.ranks.length} ranks trained
                          </small>
                          {inspected.map((c) => (
                            <div key={c.id} className={styles.tooltipChoice}>
                              {c.name !== n.name && <strong>{c.name}</strong>}
                              <TreeNodeInfo data={data} tree={tree} node={n} choice={c} rank={rank} />
                            </div>
                          ))}
                          {reason && <small>{reason}</small>}
                        </>
                      }
                    >
                      <button
                        type='button'
                        aria-label={n.name + ' ' + String(count) + ' / ' + String(n.ranks.length)}
                        aria-disabled={locked || undefined}
                        onPointerDown={(event) => {
                          touch.current = event.pointerType === 'touch'
                        }}
                        data-purchased={count > 0 || undefined}
                        aria-pressed={location === n.location}
                        onClick={() => {
                          if (touch.current) {
                            touch.current = false
                            setLocation(n.location)
                            setChoosing(true)
                            return
                          }
                          if (locked) return
                          setLocation(n.location)
                          const eligibleChoices = nextChoices.filter((c) => !c.reason)
                          if (eligibleChoices.length === 1) add(eligibleChoices[0].purchase)
                          else if (eligibleChoices.length > 1) setChoosing(true)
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
                          <GameIcon id={n.iconId} size={48} fallback={<IconGitBranch size={36} aria-hidden />} />
                        </span>
                        <small className={styles.nodeRank}>
                          {count}/{n.ranks.length}
                        </small>
                      </button>
                    </Tooltip>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      {node && (
        <Paper withBorder p='md'>
          <Stack gap='xs'>
            <Title order={4}>{node.name}</Title>
            {node.knownDiscrepancy && (
              <Alert color='yellow'>
                The listed rank count and recorded paths differ. Each rank below shows its recorded choices.
              </Alert>
            )}
            {node.knownDiscrepancy &&
              node.ranks.map((r) => (
                <Text size='sm' key={r.rank}>
                  Rank {r.rank} · {r.choices.map((c) => c.name).join(' / ')}
                </Text>
              ))}
            {!choosing && details}
            <Modal
              opened={choosing}
              onClose={() => {
                setChoosing(false)
              }}
              title={node.name + ' · Rank ' + String((selectedNode?.count ?? 0) + (choices.length ? 1 : 0))}
              centered
            >
              <Stack>{choosing && details}</Stack>
            </Modal>
          </Stack>
        </Paper>
      )}
    </Paper>
  )
}
