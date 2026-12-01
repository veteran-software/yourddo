import { Group } from '@mantine/core'
import { IconGitBranch } from '@tabler/icons-react'
import { useState } from 'react'
import { BuilderTooltip } from './BuilderTooltip'
import { GameIcon } from './artwork'
import type { Catalog, Feature, Tree, TreeNode } from './catalog'
import type { Decision } from './model'
import { TreeTooltipContent } from './TreeTooltipContent'
import styles from './builder.module.css'

type Rank = Extract<Decision, { kind: 'rank' }>

export function TreeChoicePicker({
  data,
  tree,
  node,
  choices,
  onPick
}: {
  data: Catalog
  tree: Tree
  node: TreeNode
  choices: { choice: Feature; purchase: Rank; reason?: string }[]
  onPick: (purchase: Rank) => void
}) {
  const [touchPreview, preview] = useState<number | null>(null)
  return (
    <Group gap={6} justify='center' role='group' aria-label={node.name}>
      {choices.map(({ choice, purchase, reason }) => (
        <BuilderTooltip
          rich
          key={choice.id}
          interactive={touchPreview === choice.id}
          position='top'
          openDelay={50}
          zIndex={400}
          opened={touchPreview === null ? undefined : touchPreview === choice.id}
          label={
            <TreeTooltipContent
              data={data}
              tree={tree}
              node={node}
              features={[choice]}
              title={choice.name}
              icon={choice.iconId ?? node.iconId}
              rank={purchase.rank}
              progress={'Rank ' + String(purchase.rank) + ' of ' + String(node.ranks.length)}
              reason={reason}
            />
          }
        >
          <button
            type='button'
            className={styles.rankChoice}
            aria-label={choice.name}
            aria-disabled={!!reason}
            onPointerDown={(event) => {
              preview(event.pointerType === 'touch' ? choice.id : null)
            }}
            onBlur={() => {
              preview((id) => (id === choice.id ? null : id))
            }}
            onClick={() => {
              if (!reason) onPick(purchase)
            }}
          >
            <GameIcon id={choice.iconId ?? node.iconId} size={40} fallback={<IconGitBranch aria-hidden size={28} />} />
          </button>
        </BuilderTooltip>
      ))}
    </Group>
  )
}
