import styles from './builder.module.css'
import { linkedRequirements } from './linkedRequirements'
import { requirementName, type Catalog, type Feature, type Tree, type TreeNode } from './catalog'

// These rank-one records are alternate copies of the same enhancement.
const wandMasteryVariants = new Set([
  1879180467, 1879184562, 1879180659, 1879165424, 1879153760, 1879198808, 1879198776, 1879213057, 1879226316,
  1879252165, 1879252107, 1879256154
])

function treeRequirements(data: Catalog, tree: Tree, node: TreeNode, rank: number) {
  const requirements: string[] = []
  if (tree.kind === 'epic-destiny')
    requirements.push(
      'Slotted destiny at level ' + String(data.destinyRules.fateBonusesMinimumCharacterLevel) + ' or higher'
    )
  if (rank > 1) requirements.push(node.name + ' rank ' + String(rank - 1))
  if (node.pointsSpentInTree) requirements.push(String(node.pointsSpentInTree) + ' points spent in ' + tree.name)
  for (const link of linkedRequirements(tree, node, rank))
    requirements.push(link.name + ' (rank ' + String(link.rank) + ')')
  return requirements
}
function trainingRequirements(data: Catalog, p: Feature['prerequisites']) {
  const requirements: string[] = []
  if (p?.characterLevel) requirements.push('Character level ' + String(p.characterLevel))
  if (p?.classId) requirements.push(data.classes.get(p.classId)?.name ?? 'Qualifying class')
  if (p?.classLevels?.length)
    requirements.push(
      p.classLevels
        .map((c) => (data.classes.get(c.classId)?.name ?? 'Qualifying class') + ' ' + String(c.level))
        .join(' or ')
    )
  if (p?.atCreationOnly) requirements.push('Character creation')
  if (p?.minimumAbilityScore)
    requirements.push(p.minimumAbilityScore.ability + ' ' + String(p.minimumAbilityScore.score))
  if (p?.baseAttackBonus) requirements.push('Base attack bonus ' + String(p.baseAttackBonus))
  const species = (ids: number[]) =>
    ids
      .map((id) => [...data.races.values()].find((r) => r.speciesId === id)?.name ?? 'A race specified by this feature')
      .join(' or ')
  if (p?.requiredSpeciesIds?.length) requirements.push(species(p.requiredSpeciesIds))
  if (p?.excludedSpeciesIds?.length) requirements.push('Excludes ' + species(p.excludedSpeciesIds))
  if (p?.performRanks) requirements.push(String(p.performRanks) + ' Perform ranks')
  return requirements
}
function featRequirements(data: Catalog, tree: Tree, choice: Feature) {
  const p = choice.prerequisites
  const requirements: string[] = []
  for (const id of p?.allOfFeatIds ?? []) requirements.push(requirementName(id, data, tree))
  if (p?.anyOfFeatIds?.length)
    requirements.push('One of ' + p.anyOfFeatIds.map((id) => requirementName(id, data, tree)).join(', '))
  if (p?.excludedFeatIds?.length) {
    const exclusions = p.excludedFeatIds
    if (wandMasteryVariants.has(choice.id) && exclusions.every((id) => wandMasteryVariants.has(id)))
      requirements.push('Only one version of Wand and Scroll Mastery can be trained')
    else
      requirements.push('Excludes ' + [...new Set(exclusions.map((id) => requirementName(id, data, tree)))].join(', '))
  }
  if (p && 'rules' in p) requirements.push('Additional unverified game requirements')
  return requirements
}

export function TreeNodeInfo({
  data,
  tree,
  node,
  choice,
  rank
}: Readonly<{
  data: Catalog
  tree: Tree
  node: TreeNode
  choice: Feature
  rank: number
}>) {
  const requirements = [
    ...treeRequirements(data, tree, node, rank),
    ...trainingRequirements(data, choice.prerequisites),
    ...featRequirements(data, tree, choice)
  ]
  return (
    <>
      <div style={{ whiteSpace: 'pre-line' }}>
        {choice.description?.trim() ? choice.description : 'Description unavailable.'}
      </div>
      {choice.reaperModeHitPoints !== undefined && (
        <span>+{choice.reaperModeHitPoints} Reaper-mode hit points toward the shared level cap</span>
      )}
      <div className={styles.requirements}>
        <strong>Prerequisites</strong>
        <span>{[...new Set(requirements)].join(' · ') || 'None'}</span>
      </div>
    </>
  )
}
