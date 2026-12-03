import type { Tree, TreeNode } from './catalog'

export function linkedRequirements(tree: Tree, node: TreeNode, rank: number) {
  return (node.prerequisiteLocations ?? []).map((location) => {
    const parent = tree.nodes.find((n) => n.location === location)
    const matched = tree.id === 1879212775 && node.location === 7 && location === 2
    return {
      location,
      name: parent?.name ?? 'Tree location ' + String(location),
      // Only Defense → Bastion has a confirmed upstream rank for each purchase.
      rank: matched ? rank : 1,
      unverifiedRank: tree.kind !== 'reaper' && !matched && (parent?.ranks.length ?? 0) > 1 && rank > 1
    }
  })
}
