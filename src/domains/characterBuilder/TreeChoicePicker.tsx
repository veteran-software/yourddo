import { IconGitBranch } from '@tabler/icons-react'
import { useId, useState } from 'react'
import { BuilderTooltip } from './BuilderTooltip'
import { GameIcon } from './artwork'
import { rankCost, treeCurrency, type Catalog, type Feature, type Tree, type TreeNode } from './catalog'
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
}: Readonly<{
  data: Catalog
  tree: Tree
  node: TreeNode
  choices: { choice: Feature; purchase: Rank; reason?: string }[]
  onPick: (purchase: Rank) => void
}>) {
  const [touchPreview, setTouchPreview] = useState<number | null>(null)
  const descriptionId = useId()
  return (
    <fieldset className={styles.infoChoices} aria-label={node.name}>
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
            aria-describedby={descriptionId + '-' + String(choice.id)}
            aria-disabled={!!reason}
            onPointerDown={(event) => {
              setTouchPreview(event.pointerType === 'touch' ? choice.id : null)
            }}
            onBlur={() => {
              setTouchPreview((id) => (id === choice.id ? null : id))
            }}
            onClick={() => {
              if (!reason) onPick(purchase)
            }}
          >
            <GameIcon id={choice.iconId ?? node.iconId} size={40} fallback={<IconGitBranch aria-hidden size={28} />} />
            <span>
              <strong>{choice.name}</strong>
              <small id={descriptionId + '-' + String(choice.id)}>
                {reason ??
                  (rankCost(tree, choice) !== undefined
                    ? String(rankCost(tree, choice)) + ' ' + treeCurrency(tree)
                    : 'Unpublished cost')}
              </small>
            </span>
          </button>
        </BuilderTooltip>
      ))}
    </fieldset>
  )
}
