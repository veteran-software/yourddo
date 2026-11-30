import type { Tree, TreeNode } from './catalog'

export function linkedRequirements(tree: Tree, node: TreeNode, rank: number) {
  return (node.prerequisiteLocations ?? []).map((location) => {
    // Enlightened Spirit publishes these two links but omits their rank-for-rank requirements.
    const matchingRank =
      tree.id === 1879212775 && ((location === 2 && node.location === 7) || (location === 7 && node.location === 12))
    return {
      location,
      name: tree.nodes.find((n) => n.location === location)?.name ?? 'Tree location ' + String(location),
      rank: matchingRank ? rank : 1
    }
  })
}
