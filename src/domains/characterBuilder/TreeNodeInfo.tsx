import { linkedRequirements } from './linkedRequirements'
import type { Catalog, Feature, Tree, TreeNode } from './catalog'

function requirementName(id: number, tree: Tree, data: Catalog) {
  for (const node of tree.nodes) {
    for (const rank of node.ranks) {
      const choice = rank.choices.find((c) => c.id === id)
      if (choice) return choice.name + ' (rank ' + String(rank.rank) + ')'
    }
  }
  return data.feats.get(id)?.name ?? 'Ability ' + String(id)
}

export function TreeNodeInfo({
  data,
  tree,
  node,
  choice,
  rank
}: {
  data: Catalog
  tree: Tree
  node: TreeNode
  choice: Feature
  rank: number
}) {
  const p = choice.prerequisites
  const requirements: string[] = []
  if (tree.kind === 'epic-destiny')
    requirements.push(
      'Slotted destiny at level ' + String(data.destinyRules.fateBonusesMinimumCharacterLevel) + ' or higher'
    )
  if (rank > 1) requirements.push(node.name + ' rank ' + String(rank - 1))
  if (node.pointsSpentInTree) requirements.push(String(node.pointsSpentInTree) + ' points spent in ' + tree.name)
  for (const link of linkedRequirements(tree, node, rank))
    requirements.push(link.name + ' (rank ' + String(link.rank) + ')')
  if (p?.characterLevel) requirements.push('Character level ' + String(p.characterLevel))
  if (p?.classId) requirements.push(data.classes.get(p.classId)?.name ?? 'Class ' + String(p.classId))
  if (p?.classLevels?.length)
    requirements.push(
      p.classLevels
        .map((c) => (data.classes.get(c.classId)?.name ?? 'Class ' + String(c.classId)) + ' ' + String(c.level))
        .join(' or ')
    )
  if (p?.atCreationOnly) requirements.push('Character creation')
  if (p?.minimumAbilityScore)
    requirements.push(p.minimumAbilityScore.ability + ' ' + String(p.minimumAbilityScore.score))
  if (p?.baseAttackBonus) requirements.push('Base attack bonus ' + String(p.baseAttackBonus))
  const species = (ids: number[]) =>
    ids
      .map((id) => [...data.races.values()].find((r) => r.speciesId === id)?.name ?? 'Species ' + String(id))
      .join(' or ')
  if (p?.requiredSpeciesIds?.length) requirements.push(species(p.requiredSpeciesIds))
  if (p?.excludedSpeciesIds?.length) requirements.push('Excludes ' + species(p.excludedSpeciesIds))
  if (p?.performRanks) requirements.push(String(p.performRanks) + ' Perform ranks')
  for (const id of p?.allOfFeatIds ?? []) requirements.push(requirementName(id, tree, data))
  if (p?.anyOfFeatIds?.length)
    requirements.push('One of ' + p.anyOfFeatIds.map((id) => requirementName(id, tree, data)).join(', '))
  if (p?.excludedFeatIds?.length)
    requirements.push('Excludes ' + p.excludedFeatIds.map((id) => requirementName(id, tree, data)).join(', '))
  if (p && 'rules' in p) requirements.push('Additional unverified game requirements')
  return (
    <>
      <div style={{ whiteSpace: 'pre-line' }}>
        {choice.description?.trim() ? choice.description : 'Description unavailable.'}
      </div>
      <div>
        <strong>Prerequisites</strong> · {[...new Set(requirements)].join(' · ') || 'None'}
      </div>
    </>
  )
}
