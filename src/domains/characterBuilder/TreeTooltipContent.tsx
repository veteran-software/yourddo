import { IconCheck, IconGitBranch, IconLock } from '@tabler/icons-react'
import { TooltipHeader } from './TooltipHeader'
import type { Catalog, Feature, Tree, TreeNode } from './catalog'
import { TreeNodeInfo } from './TreeNodeInfo'
import styles from './builder.module.css'

export function TreeTooltipContent({
  data,
  tree,
  node,
  features,
  title,
  icon,
  rank,
  progress,
  reason,
  complete = false
}: {
  data: Catalog
  tree: Tree
  node: TreeNode
  features: Feature[]
  title: string
  icon?: number
  rank: number
  progress: string
  reason?: string
  complete?: boolean
}) {
  const epic = tree.kind === 'epic-destiny'
  function costBadge(feature: Feature, label: string) {
    const cost = epic ? feature.destinyPointCost : feature.apCost
    return (
      <span className={styles.tipCost}>
        <span>{label}</span>
        <b>{cost === undefined ? 'Unpublished' : String(cost) + (epic ? ' DP' : ' AP')}</b>
      </span>
    )
  }
  return (
    <>
      <TooltipHeader
        title={title}
        subtitle={tree.name + ' · ' + (node.tier ? 'Tier ' + String(node.tier) : 'Core')}
        icon={icon}
        fallback={<IconGitBranch size={22} aria-hidden />}
      >
        {features.length === 1 && costBadge(features[0], complete ? 'Last rank cost' : 'Rank cost')}
      </TooltipHeader>
      <div className={styles.tipBody} tabIndex={features.length > 1 ? 0 : undefined}>
        {features.map((f) => (
          <div className={styles.tooltipChoice} key={f.id}>
            {features.length === 1 && f.name !== title && <strong className={styles.tipChoiceName}>{f.name}</strong>}
            {features.length > 1 && (
              <div className={styles.tipChoiceHeading}>
                <strong className={styles.tipChoiceName}>{f.name}</strong>
                {costBadge(f, 'Rank cost')}
              </div>
            )}
            <TreeNodeInfo data={data} tree={tree} node={node} choice={f} rank={rank} />
          </div>
        ))}
        {node.knownDiscrepancy && (
          <div className={styles.tooltipChoice}>
            <strong className={styles.tipChoiceName}>Recorded rank paths</strong>
            <span>The listed rank count differs by choice.</span>
            {node.ranks.map((r) => (
              <small key={r.rank}>
                Rank {r.rank} · {r.choices.map((c) => c.name).join(' / ')}
              </small>
            ))}
          </div>
        )}
      </div>
      <div className={styles.tipFooter}>
        <div>
          <strong>{progress}</strong>
          {complete && (
            <span>
              <IconCheck size={14} aria-hidden />
              Fully trained
            </span>
          )}
        </div>
        {reason && !complete && (
          <p>
            <IconLock size={14} aria-hidden />
            {reason}
          </p>
        )}
      </div>
    </>
  )
}
