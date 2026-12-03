import type { Catalog, Feature, Tree, TreeNode } from './catalog'
import { maxClassTrees, type Build, type Decision } from './model'
import { startingPointBuy } from './pointBuy'
import { calculate, eligibleAlignments, rankPurchase, skillTraining } from './sheet'

export const quickStartEnhancementLevel = 20

export interface EnhancementGoal {
  tree: Tree
  node: TreeNode
  choice: number
}
export interface QuickStartOptions {
  raceId: number
  classId: number
  primary: string | null
  secondary: string | null
  increases: string | null
  skills: number[]
  through: number
  goals: EnhancementGoal[]
}

function planTree(build: Build, data: Catalog, tree: Tree, goals: EnhancementGoal[]) {
  const purchases: string[] = []
  const required = new Map<number, number>()
  const requiredChoices = new Set<number>()
  const excludedChoices = new Set<number>()
  function collect(n: TreeNode, rank: number, choiceId?: number) {
    const seen = (required.get(n.location) ?? 0) >= rank
    if (seen && (choiceId === undefined || requiredChoices.has(choiceId))) return
    required.set(n.location, Math.max(rank, required.get(n.location) ?? 0))
    if (choiceId !== undefined) requiredChoices.add(choiceId)
    for (const location of n.prerequisiteLocations ?? []) {
      const parent = tree.nodes.find((candidate) => candidate.location === location)
      if (parent) collect(parent, 1)
    }
    for (const r of n.ranks.filter((entry) => entry.rank <= rank)) {
      const selected = r.choices.length === 1 ? r.choices[0] : r.choices.find((c) => c.id === choiceId)
      for (const id of selected?.prerequisites?.excludedFeatIds ?? []) excludedChoices.add(id)
      for (const id of selected?.prerequisites?.allOfFeatIds ?? []) {
        for (const parent of tree.nodes) {
          const upstream = parent.ranks.find((v) => v.choices.some((c) => c.id === id))
          if (upstream) collect(parent, upstream.rank, id)
        }
      }
    }
  }
  for (const goal of goals) collect(goal.node, 1, goal.choice)
  function compatible(choice: Feature) {
    return (
      !excludedChoices.has(choice.id) && !choice.prerequisites?.excludedFeatIds?.some((id) => requiredChoices.has(id))
    )
  }
  const firstCore = tree.nodes.find(
    (n) =>
      n.tier === 0 &&
      !n.pointsSpentInTree &&
      n.ranks[0]?.choices.some(
        (c) =>
          compatible(c) &&
          !c.prerequisites?.allOfFeatIds?.length &&
          !c.prerequisites?.classLevels?.some((v) => v.level > 1)
      )
  )
  if (firstCore) collect(firstCore, 1)
  for (;;) {
    const s = calculate(build, data, quickStartEnhancementLevel)
    const issue = s.issues[0]
    if (issue) throw Error('Level ' + String(issue.level) + ': ' + issue.reason)
    if (
      goals.every((g) => s.ownedChoices.has(g.choice) && s.ranks.has(String(tree.id) + '/' + String(g.node.location)))
    )
      return { tree, goals, purchases }
    const spent = s.spent.get(tree.id) ?? 0
    const ranks = tree.nodes.map((n) => ({
      n,
      rank: (s.ranks.get(String(tree.id) + '/' + String(n.location))?.rank ?? 0) + 1
    }))
    const pending = ranks.filter(({ n, rank }) => rank <= (required.get(n.location) ?? 0))
    const gates = pending.map(({ n }) => n.pointsSpentInTree ?? 0).filter((gate) => gate > spent)
    const gap = Math.min(...gates) - spent
    let blockerGate = Infinity
    let blocker = 'The selected abilities require incompatible choices or an unavailable prerequisite.'
    const eligible = ranks.flatMap(({ n, rank }) => {
      const mandatory = rank <= (required.get(n.location) ?? 0)
      if (!mandatory && (!gates.length || n.tier === 5 || n.pointsSpentInTree === 40)) return []
      const choices = n.ranks.find((r) => r.rank === rank)?.choices ?? []
      const specific = choices.filter((c) => requiredChoices.has(c.id))
      return (specific.length ? specific : choices).flatMap((c) => {
        if (!compatible(c)) return []
        const decision: Extract<Decision, { kind: 'rank' }> = {
          kind: 'rank',
          tree: tree.id,
          location: n.location,
          rank,
          choice: c.id,
          pool: 'Ordinary AP'
        }
        const result = rankPurchase(decision, s, build, data)
        if (typeof result === 'string' || result.unverifiedLink) {
          const gate = n.pointsSpentInTree ?? 0
          if (mandatory && gate < blockerGate) {
            blockerGate = gate
            blocker = n.name + ': ' + (typeof result === 'string' ? result : (result.unverifiedLink ?? blocker))
          }
          return []
        }
        return [{ decision, cost: result.cost, mandatory, name: c.name, isCore: n === firstCore }]
      })
    })
    // Buy shared prerequisites before filler. Fill only to the next gate, favoring exact fits.
    eligible.sort(
      (a, b) =>
        Number(b.mandatory) - Number(a.mandatory) ||
        Number(b.isCore) - Number(a.isCore) ||
        Math.max(0, a.cost - gap) - Math.max(0, b.cost - gap) ||
        (a.mandatory ? a.cost - b.cost : b.cost - a.cost)
    )
    const next = eligible[0]
    if (!next) throw Error(tree.name + ': ' + blocker)
    build.levels[quickStartEnhancementLevel - 1].decisions.push(next.decision)
    const role = goals.some((g) => g.choice === next.decision.choice)
      ? 'Goal'
      : next.mandatory
        ? 'Prerequisite'
        : 'Suggested spend'
    purchases.push(next.name + ' · rank ' + String(next.decision.rank) + ' · ' + String(next.cost) + ' AP · ' + role)
  }
}

export function previewQuickStart(source: Build, data: Catalog, o: QuickStartOptions) {
  const b = structuredClone(source)
  const race = data.races.get(o.raceId)
  const iconic = data.classes.get(b.iconicId ?? -1)
  b.raceId = o.raceId
  for (const ability of [o.primary, o.secondary]) {
    if (!ability) continue
    for (;;) {
      const buy = startingPointBuy(b, race, iconic)
      if (buy.remaining === null) throw Error(buy.reason)
      const cost = buy.rows.find((r) => r.ability === ability)?.increaseCost
      if (!cost || cost > buy.remaining) break
      b.abilities[ability]++
    }
  }
  b.levels.slice(0, 20).forEach((l, i) => {
    l.classId ??= (i === 0 ? iconic?.startingClassId : undefined) ?? o.classId
  })
  const alignments = eligibleAlignments(b, data)
  if (!alignments.includes(b.alignment) && alignments[0]) b.alignment = alignments[0]
  const training: { level: number; increases: boolean; points: number[]; remaining: number; belowCap: string[] }[] = []
  for (let i = 0; i < Math.min(b.levels.length, o.through); i++) {
    const level = i + 1
    const decisions = b.levels[i].decisions
    const increases = !!o.increases && level % 4 === 0 && !decisions.some((d) => d.kind === 'ability')
    if (increases && o.increases) decisions.push({ kind: 'ability', ability: o.increases })
    if (level > 20 && !increases) continue
    const sheet = calculate(b, data, level)
    let remaining = sheet.skillPointsRemaining
    const belowCap: string[] = []
    const points = o.skills.map((id) => {
      const skill = data.skills.get(id)
      const info = skill && skillTraining(sheet, skill, data)
      const spend = info ? Math.min(remaining, Math.floor((info.cap - info.ranks) / info.gain)) : 0
      if (skill && level <= 20 && (!info || info.ranks + spend * info.gain < info.cap)) belowCap.push(skill.name)
      if (spend > 0) {
        decisions.push({ kind: 'skill', id, points: spend })
        remaining -= spend
      }
      return spend
    })
    training.push({ level, increases, points, remaining, belowCap })
  }
  const trees = Map.groupBy(o.goals, (g) => g.tree.id)
  if (trees.size) {
    const trained = b.levels.flatMap((l) =>
      l.decisions.flatMap((d) => (d.kind === 'rank' && data.treeIndex.get(d.tree)?.kind === 'class' ? [d.tree] : []))
    )
    const needed = [...new Set([...trained, ...trees.keys()])]
    if (needed.length > maxClassTrees) throw Error('These goals need more than three class tree slots.')
    b.classTrees = [...new Set([...needed, ...(b.classTrees ?? [])])].slice(0, maxClassTrees)
  }
  const groups = [...trees.values()]
  const plan = (order: EnhancementGoal[][]) => order.map((group) => planTree(b, data, group[0].tree, group))
  const decisions = b.levels[quickStartEnhancementLevel - 1].decisions
  const before = decisions.length
  let paths: ReturnType<typeof plan>
  try {
    paths = plan(groups)
  } catch (error) {
    if (groups.length !== 2) throw error
    // Filler in the first tree can exclude an otherwise valid purchase in the second.
    decisions.length = before
    try {
      paths = plan(groups.reverse())
    } catch {
      throw error
    }
  }
  const sheet = calculate(b, data)
  const issue = sheet.issues[0]
  if (issue) throw Error('Level ' + String(issue.level) + ': ' + issue.reason)
  return { build: b, training, paths, sheet }
}
