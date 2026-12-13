import { isSheetToggle, type Catalog, type Feature, type Requirements, type Tree, type TreeNode } from './catalog'
import { lastPlannedLevel, maxClassTrees, type Build, type Decision, type Slot } from './model'
import { linkedRequirements } from './linkedRequirements'
import { pastLifeProgress } from './pastLives'
import { startingPointBuy } from './pointBuy'
import { calculate, eligibleAlignments, ownsPrerequisite, rankPurchase, skillTraining, type Sheet } from './sheet'

const lastHeroicLevel = 20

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

function missingFeats(p: Requirements | undefined, sheet: Sheet, data: Catalog) {
  const owns = (id: number) => ownsPrerequisite(id, sheet, data)
  const groups = (p?.allOfFeatIds ?? []).filter((id) => !owns(id)).map((id) => [id])
  if (p?.anyOfFeatIds?.length && !p.anyOfFeatIds.some(owns)) groups.push(p.anyOfFeatIds)
  return groups
}

interface FeatPick {
  level: number
  id: number
  slot: Slot
}

// Trial branches share untouched levels. A rejected feat or slot cannot change the draft.
function addFeat(build: Build, { level, id, slot }: FeatPick): Build {
  return {
    ...build,
    levels: build.levels.map((l, i) =>
      i === level - 1 ? { ...l, decisions: [...l.decisions, { kind: 'feat', id, slot }] } : l
    )
  }
}

function prerequisiteFeats(build: Build, groups: number[][], data: Catalog, allowPointBuy: boolean) {
  const options = new WeakMap<Build, Map<number, Sheet>>()
  const slots: Slot[] = ['Class', 'Racial choice', 'Creation bonus', 'General']
  function earliestPick(draft: Build, id: number) {
    const cached = options.get(draft) ?? new Map<number, Sheet>()
    options.set(draft, cached)
    for (let level = 1; level <= lastHeroicLevel; level++) {
      const at = cached.get(level) ?? calculate(draft, data, level, false, true)
      cached.set(level, at)
      // At the same level, prefer a confirmed, restricted award to a general feat slot.
      const eligible = slots.filter((s) => at.featOptions.get(s)?.some((f) => f.id === id))
      const slot = eligible.find((s) => !at.provisionalSlots.has(s)) ?? eligible[0]
      if (!slot) continue
      const trained = addFeat(draft, { level, slot, id })
      if (!calculate(trained, data).issues.length) return { draft: trained, level }
    }
  }
  interface Result {
    draft: Build
    count: number
    level: number
  }

  function pickWithPointBuy(draft: Build, feat: Feature, allowAbilitySpend: boolean) {
    const min = feat.prerequisites?.minimumAbilityScore
    let pick = earliestPick(draft, feat.id)
    if (pick || !allowAbilitySpend || !min) return pick
    const iconic = data.classes.get(draft.iconicId ?? -1)
    const race = data.races.get(iconic?.raceId ?? draft.raceId ?? -1)
    const { qualifyingReincarnations } = pastLifeProgress(data, draft.pastLives)
    let buy = startingPointBuy(draft, race, iconic, qualifyingReincarnations)
    while (!pick) {
      const row = buy.rows.find((r) => r.ability === min.ability)
      if (!row?.increaseCost || row.score >= min.score || buy.remaining === null || row.increaseCost > buy.remaining)
        break
      draft = { ...draft, abilities: { ...draft.abilities, [min.ability]: row.purchased + 1 } }
      pick = earliestPick(draft, feat.id)
      buy = startingPointBuy(draft, race, iconic, qualifyingReincarnations)
    }
    return pick
  }

  function bestAlternative(
    current: Build,
    ids: number[],
    sheet: Sheet,
    ancestors: number[],
    allowAbilitySpend: boolean
  ) {
    let best: Result | undefined
    for (const id of ids) {
      const f = data.feats.get(id)
      if (!f || f.hidden || ancestors.includes(id)) continue
      const chain = train(current, missingFeats(f.prerequisites, sheet, data), [...ancestors, id], allowAbilitySpend)
      if (!chain) continue
      const pick = pickWithPointBuy(chain.draft, f, allowAbilitySpend)
      if (!pick) continue
      const count = chain.count + 1
      if (!best || pick.level < best.level || (pick.level === best.level && count < best.count))
        best = { ...pick, count }
      if (best.level === 1 && best.count === 1) break
    }
    return best
  }
  function train(
    current: Build,
    requirements: number[][],
    ancestors: number[],
    allowAbilitySpend: boolean
  ): Result | undefined {
    let result = { draft: current, count: 0, level: 0 }
    for (const ids of requirements) {
      const sheet = calculate(result.draft, data, lastHeroicLevel)
      if (ids.some((id) => ownsPrerequisite(id, sheet, data))) continue
      const best = bestAlternative(result.draft, ids, sheet, ancestors, allowAbilitySpend)
      if (!best) return
      result = { ...best, count: result.count + best.count }
    }
    return result
  }
  return (train(build, groups, [], false) ?? (allowPointBuy ? train(build, groups, [], true) : undefined))?.draft
}

function abilityGain(feature: Feature, ability: string | null) {
  if (!ability || feature.requiredStanceStatId || feature.attackFormFeatIds || isSheetToggle(feature)) return 0
  let total = 0
  for (const change of feature.statChanges ?? []) {
    if (
      change.displayName === ability &&
      change.operation === 'Add' &&
      change.unit === 'points' &&
      !change.internal &&
      !change.reaperModeOnly &&
      !change.whileWearing &&
      !change.requiresActiveBlocking &&
      !change.weaponGroup &&
      !change.valueFrom &&
      !change.unitNeedsReview &&
      typeof change.value === 'number'
    ) {
      total += change.value
    }
  }
  return total
}

function treePlan(
  tree: Tree,
  goals: EnhancementGoal[],
  baseline: Sheet,
  data: Catalog,
  { primary, secondary }: QuickStartOptions
) {
  const preferAbilities = (a: Feature, b: Feature) =>
    abilityGain(b, primary) - abilityGain(a, primary) || abilityGain(b, secondary) - abilityGain(a, secondary)

  const required = new Map<number, number>()
  const requiredChoices = new Set<number>()
  const excludedChoices = new Set<number>()
  const alternatives: number[][] = []
  function collectChoice(selected?: Feature) {
    if (selected?.prerequisites?.anyOfFeatIds?.length) alternatives.push(selected.prerequisites.anyOfFeatIds)
    for (const id of selected?.prerequisites?.excludedFeatIds ?? []) {
      // A self-exclusion prevents buying the rank twice. Its first purchase is legal.
      if (id !== selected?.id) excludedChoices.add(id)
    }
    for (const id of selected?.prerequisites?.allOfFeatIds ?? []) {
      for (const parent of tree.nodes) {
        const upstream = parent.ranks.find((v) => v.choices.some((c) => c.id === id))
        if (upstream) collect(parent, upstream.rank, id)
      }
    }
  }
  function collect(n: TreeNode, rank: number, choiceId?: number) {
    const seen = (required.get(n.location) ?? 0) >= rank
    if (seen && (choiceId === undefined || requiredChoices.has(choiceId))) return
    required.set(n.location, Math.max(rank, required.get(n.location) ?? 0))
    if (choiceId !== undefined) requiredChoices.add(choiceId)
    for (const { location, rank: parentRank } of linkedRequirements(tree, n, rank)) {
      const parent = tree.nodes.find((candidate) => candidate.location === location)
      if (parent) collect(parent, parentRank)
    }
    for (const r of n.ranks.filter((entry) => entry.rank <= rank)) {
      const selected = r.choices.length === 1 ? r.choices[0] : r.choices.find((c) => c.id === choiceId)
      collectChoice(selected)
    }
  }
  for (const goal of goals) collect(goal.node, 1, goal.choice)
  function compatible(choice: Feature) {
    return (
      !excludedChoices.has(choice.id) &&
      !choice.prerequisites?.excludedFeatIds?.some((id) => id !== choice.id && requiredChoices.has(id))
    )
  }
  const firstCore = tree.nodes.find(
    (n) =>
      n.tier === 0 &&
      !n.pointsSpentInTree &&
      n.ranks[0]?.choices.some((c) => compatible(c) && !c.prerequisites?.classLevels?.some((v) => v.level > 1))
  )
  if (firstCore) collect(firstCore, 1)
  for (const ids of alternatives) {
    if (ids.some((id) => ownsPrerequisite(id, baseline, data) || requiredChoices.has(id))) continue
    const parent = tree.nodes
      .flatMap((n) =>
        n.ranks.flatMap((r) =>
          r.choices
            .filter((choice) => ids.includes(choice.id) && compatible(choice))
            .map((choice) => ({ n, r, choice }))
        )
      )
      .sort((a, b) => preferAbilities(a.choice, b.choice))
      .find(({ n, r, choice }) => {
        const bought = baseline.ranks.get(String(tree.id) + '/' + String(n.location))
        return (
          (!bought || bought.rank < r.rank || bought.choice === choice.id) &&
          !r.choices.some((c) => requiredChoices.has(c.id) && c.id !== choice.id)
        )
      })
    if (parent) collect(parent.n, parent.r.rank, parent.choice.id)
  }
  const performRanks = requiredPerformRanks(tree, required, requiredChoices, compatible)
  return { tree, goals, required, requiredChoices, compatible, firstCore, performRanks, preferAbilities }
}

function requiredPerformRanks(
  tree: Tree,
  required: Map<number, number>,
  requiredChoices: Set<number>,
  compatible: (choice: Feature) => boolean
) {
  let performRanks = 0
  for (const n of tree.nodes) {
    for (const r of n.ranks.slice(0, required.get(n.location) ?? 0)) {
      const specific = r.choices.filter((c) => requiredChoices.has(c.id))
      const choices = specific.length ? specific : r.choices.filter(compatible)
      if (choices.length)
        performRanks = Math.max(performRanks, Math.min(...choices.map((c) => c.prerequisites?.performRanks ?? 0)))
    }
  }
  return performRanks
}

type TreePlan = ReturnType<typeof treePlan>

// Each required purchase can pay toward later gates, but cannot pay toward its own gate.
function minimumAP(plan: TreePlan, sheet: Sheet, next?: Extract<Decision, { kind: 'rank' }>, cost = 0) {
  const { tree, required, requiredChoices, compatible } = plan
  const spent = sheet.spent.get(tree.id) ?? 0
  let total = spent + cost
  const nodes = tree.nodes
    .filter((n) => required.has(n.location))
    .sort((a, b) => (a.pointsSpentInTree ?? 0) - (b.pointsSpentInTree ?? 0))
  for (const n of nodes) {
    const owned =
      next?.location === n.location
        ? next.rank
        : (sheet.ranks.get(String(tree.id) + '/' + String(n.location))?.rank ?? 0)
    for (const r of n.ranks) {
      if (r.rank <= owned || r.rank > (required.get(n.location) ?? 0)) continue
      const specific = r.choices.filter((c) => requiredChoices.has(c.id))
      const costs = (specific.length ? specific : r.choices).filter(compatible).flatMap((c) => c.apCost ?? [])
      total = Math.max(total, n.pointsSpentInTree ?? 0) + (costs.length ? Math.min(...costs) : 0)
    }
  }
  return total - spent
}

interface PlannedEnhancement {
  decision: Extract<Decision, { kind: 'rank' }>
  role: 'Goal' | 'Prerequisite' | 'Suggested spend'
  firstCore: boolean
}

interface Candidate {
  choice: Feature
  decision: Extract<Decision, { kind: 'rank' }>
  cost: number
  mandatory: boolean
  isCore: boolean
  optionalTierFive: boolean
  draft?: Build
}

function choosePurchase(
  build: Build,
  data: Catalog,
  plan: TreePlan,
  s: Sheet,
  reserve: number,
  tierFiveTree: number | undefined
) {
  const { tree, required, requiredChoices, compatible, firstCore, preferAbilities } = plan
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
  const needsTraining: { candidate: Candidate; groups: number[][] }[] = []
  const available = s.pools['Ordinary AP'] - reserve

  function recordBlocker(node: TreeNode, candidate: Candidate, result: ReturnType<typeof rankPurchase>) {
    const gate = node.pointsSpentInTree ?? 0
    if (gate <= spent && typeof result === 'string') {
      const groups = missingFeats(candidate.choice.prerequisites, s, data)
      if (groups.length && groups.every((g) => g.some((id) => data.feats.has(id))))
        needsTraining.push({ candidate, groups })
    }
    if (candidate.mandatory && gate < blockerGate) {
      blockerGate = gate
      blocker = node.name + ': ' + (typeof result === 'string' ? result : (result.unverifiedLink ?? blocker))
    }
  }
  const eligible: Candidate[] = ranks.flatMap(({ n, rank }) => {
    const mandatory = rank <= (required.get(n.location) ?? 0)
    if (
      !mandatory &&
      (!gates.length ||
        (n.tier === 5 && tierFiveTree !== undefined && tierFiveTree !== tree.id) ||
        n.pointsSpentInTree === 40)
    )
      return []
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
      const cost = c.apCost
      if (cost === undefined) return []
      const candidate = {
        choice: c,
        decision,
        cost,
        mandatory,
        isCore: n === firstCore,
        optionalTierFive: !mandatory && n.tier === 5
      }
      if (minimumAP(plan, s, decision, cost) > available) return []
      const result = rankPurchase(decision, s, build, data)
      if (typeof result === 'string' || result.unverifiedLink) {
        recordBlocker(n, candidate, result)
        return []
      }
      return [candidate]
    })
  })
  function unlockCandidate(allowFillerPointBuy: boolean) {
    for (const { candidate, groups } of needsTraining) {
      if (!candidate.mandatory && eligible.length) break
      const draft = prerequisiteFeats(build, groups, data, candidate.mandatory || allowFillerPointBuy)
      if (!draft) continue
      const result = rankPurchase(candidate.decision, calculate(draft, data, s.level), draft, data)
      if (typeof result !== 'string' && !result.unverifiedLink) return { ...candidate, draft }
    }
  }
  if (!eligible.some((candidate) => candidate.mandatory)) {
    needsTraining.sort(
      (a, b) =>
        Number(b.candidate.mandatory) - Number(a.candidate.mandatory) ||
        preferAbilities(a.candidate.choice, b.candidate.choice)
    )
    // Try existing ability scores first. A spending gate can make a filler feat's ability prerequisite necessary.
    const next = unlockCandidate(false) ?? (!eligible.length && unlockCandidate(true))
    if (next) eligible.push(next)
  }
  // Buy shared prerequisites before filler. Fill only to the next gate, favoring exact fits.
  eligible.sort(
    (a, b) =>
      Number(b.mandatory) - Number(a.mandatory) ||
      Number(b.isCore) - Number(a.isCore) ||
      Number(a.optionalTierFive) - Number(b.optionalTierFive) ||
      Math.max(0, a.cost - gap) - Math.max(0, b.cost - gap) ||
      preferAbilities(a.choice, b.choice) ||
      (a.mandatory ? a.cost - b.cost : b.cost - a.cost)
  )
  const next = eligible[0]
  if (!next) throw new Error(tree.name + ': ' + blocker)
  return next
}

function planTree(
  build: Build,
  data: Catalog,
  plan: TreePlan,
  reserve: number,
  tierFiveTree: number | undefined,
  planningLevel: number
) {
  const { tree, goals } = plan
  const purchases: PlannedEnhancement[] = []
  for (;;) {
    const s = calculate(build, data, planningLevel)
    const issue = s.issues[0]
    if (issue) throw new Error('Level ' + String(issue.level) + ': ' + issue.reason)
    if (
      goals.every((g) => s.ownedChoices.has(g.choice) && s.ranks.has(String(tree.id) + '/' + String(g.node.location)))
    )
      return { tree, goals, purchases }
    const next = choosePurchase(build, data, plan, s, reserve, tierFiveTree)
    if (next.draft) {
      build.levels = next.draft.levels
      build.abilities = next.draft.abilities
    }
    build.levels[planningLevel - 1].decisions.push(next.decision)
    let role: PlannedEnhancement['role'] = next.mandatory ? 'Prerequisite' : 'Suggested spend'
    if (goals.some((g) => g.choice === next.decision.choice)) role = 'Goal'
    purchases.push({ decision: next.decision, role, firstCore: next.isCore })
  }
}

function moveNextPurchase(build: Build, data: Catalog, level: number, pending: PlannedEnhancement[], last: Decision[]) {
  const here = build.levels[level - 1].decisions
  const sheet = calculate(build, data, level)
  for (const [index, { decision }] of pending.entries()) {
    const purchase = rankPurchase(decision, sheet, build, data)
    if (typeof purchase === 'string' || purchase.unverifiedLink) continue
    const from = last.indexOf(decision)
    last.splice(from, 1)
    here.push(decision)
    if (!calculate(build, data).issues.length) {
      pending.splice(index, 1)
      return true
    }
    here.pop()
    last.splice(from, 0, decision)
  }
  return false
}

const purchasePriority = { Goal: 1, Prerequisite: 2, 'Suggested spend': 3 }
function priority(p: PlannedEnhancement) {
  return p.firstCore ? 0 : purchasePriority[p.role]
}

// Keep the completed goal path as a fallback. Move only Quick Start purchases, and only
// when replaying the move preserves all later choices, including the player's reserved AP.
function scheduleEnhancements(
  build: Build,
  data: Catalog,
  paths: ReturnType<typeof planTree>[],
  planningLevel: number
) {
  const byDecision = new Map(paths.flatMap((path) => path.purchases.map((p) => [p.decision, p] as const)))
  const tierFive = paths.find((path) => path.goals.some((g) => g.node.tier === 5))?.tree.id
  const pending = [...byDecision.values()].sort(
    (a, b) => priority(a) - priority(b) || Number(b.decision.tree === tierFive) - Number(a.decision.tree === tierFive)
  )
  const last = build.levels[planningLevel - 1]?.decisions
  if (!last) return []
  for (let level = 1; pending.length && level < planningLevel; level++) {
    while (moveNextPurchase(build, data, level, pending, last)) {
      // A successful purchase can unlock another rank within the same level.
    }
  }

  const trees = new Map(paths.map(({ tree }) => [tree.id, tree]))
  return build.levels.flatMap((l, i) => {
    const purchases = l.decisions.flatMap((d) => {
      if (d.kind !== 'rank') return []
      const tree = trees.get(d.tree)
      if (!tree) return []
      const choice = tree.nodes
        .find((n) => n.location === d.location)
        ?.ranks.find((r) => r.rank === d.rank)
        ?.choices.find((c) => c.id === d.choice)
      if (!choice) return []
      return [
        {
          tree: tree.name,
          name: choice.name,
          rank: d.rank,
          cost: choice.apCost ?? 0,
          role: byDecision.get(d)?.role ?? 'Already planned'
        }
      ]
    })
    return purchases.length ? [{ level: i + 1, purchases, spent: purchases.reduce((sum, p) => sum + p.cost, 0) }] : []
  })
}

function startingBuild(source: Build, data: Catalog, o: QuickStartOptions) {
  const b = structuredClone(source)
  const race = data.races.get(o.raceId)
  const iconic = data.classes.get(b.iconicId ?? -1)
  b.raceId = o.raceId
  b.plannedLevel = o.through
  const { qualifyingReincarnations } = pastLifeProgress(data, b.pastLives)
  for (const ability of [o.primary, o.secondary]) {
    if (!ability) continue
    for (;;) {
      const buy = startingPointBuy(b, race, iconic, qualifyingReincarnations)
      if (buy.remaining === null) throw new Error(buy.reason)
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
  return b
}

function planTrees(b: Build, data: Catalog, o: QuickStartOptions) {
  const trees = Map.groupBy(o.goals, (g) => g.tree.id)
  if (trees.size) {
    const trained = b.levels.flatMap((l) =>
      l.decisions.flatMap((d) => (d.kind === 'rank' && data.treeIndex.get(d.tree)?.kind === 'class' ? [d.tree] : []))
    )
    const needed = [...new Set([...trained, ...trees.keys()])]
    if (needed.length > maxClassTrees) throw new Error('These goals need more than three class tree slots.')
    b.classTrees = [...new Set([...needed, ...(b.classTrees ?? [])])].slice(0, maxClassTrees)
  }
  // Plan after existing AP purchases, then move only the newly added ranks to earlier legal levels.
  const planningLevel = Math.max(
    lastHeroicLevel,
    b.levels.findLastIndex((l) => l.decisions.some((d) => d.kind === 'rank' && d.pool === 'Ordinary AP')) + 1
  )
  const baseline = calculate(b, data, planningLevel)
  const plans = [...trees.values()].map((goals) => treePlan(goals[0].tree, goals, baseline, data, o))
  return { baseline, plans }
}

function spendSkill(b: Build, data: Catalog, level: number, id: number, maximum: number) {
  if (maximum <= 0) return 0
  const later = b.levels.findLastIndex((l) => l.decisions.some((d) => d.kind === 'skill' && d.id === id)) + 1
  const decisions = b.levels[level - 1].decisions
  for (let points = maximum; points > 0; points--) {
    decisions.push({ kind: 'skill', id, points })
    if (
      later <= level ||
      !calculate(b, data, later).issues.some(({ level: at, index }) => {
        const d = b.levels[at - 1].decisions[index]
        return d?.kind === 'skill' && d.id === id
      })
    )
      return points
    decisions.pop()
  }
  return 0
}

function trainPerform(b: Build, data: Catalog, level: number, sheet: Sheet, missing: number) {
  const perform = data.skills.get(1879048609)
  const info = missing > 0 && perform && skillTraining(sheet, perform, data)
  if (!info) return { points: 0, ranks: 0 }
  const maximum = Math.min(
    sheet.skillPointsRemaining,
    Math.floor((info.cap - info.ranks) / info.gain),
    Math.ceil(missing / info.gain)
  )
  const points = spendSkill(b, data, level, perform.id, maximum)
  return { points, ranks: points * info.gain }
}

function planTraining(b: Build, data: Catalog, o: QuickStartOptions, plans: TreePlan[], baseline: Sheet) {
  let missingPerform = Math.max(0, ...plans.map((p) => p.performRanks)) - (baseline.skills.get(1879048609) ?? 0)
  const training: {
    level: number
    performPoints: number
    increases: boolean
    points: number[]
    remaining: number
    belowCap: string[]
  }[] = []
  for (let i = 0; i < Math.min(b.levels.length, o.through); i++) {
    const level = i + 1
    const decisions = b.levels[i].decisions
    const increases = !!o.increases && level % 4 === 0 && !decisions.some((d) => d.kind === 'ability')
    if (increases && o.increases) decisions.push({ kind: 'ability', ability: o.increases })
    if (level > 20 && !increases) continue
    let sheet = calculate(b, data, level)
    const { points: performPoints, ranks } = trainPerform(b, data, level, sheet, missingPerform)
    if (performPoints > 0) {
      missingPerform -= ranks
      sheet = calculate(b, data, level)
    }
    let remaining = sheet.skillPointsRemaining
    const belowCap: string[] = []
    const points = o.skills.map((id) => {
      const skill = data.skills.get(id)
      const info = skill && skillTraining(sheet, skill, data)
      const spend = info
        ? spendSkill(b, data, level, id, Math.min(remaining, Math.floor((info.cap - info.ranks) / info.gain)))
        : 0
      if (skill && level <= 20 && (!info || info.ranks + spend * info.gain < info.cap)) belowCap.push(skill.name)
      remaining -= spend
      return spend
    })
    training.push({ level, performPoints, increases, points, remaining, belowCap })
  }
  return training
}

function purchaseGoalPaths(b: Build, data: Catalog, o: QuickStartOptions, plans: TreePlan[], baseline: Sheet) {
  const budgets = plans.map((plan) => minimumAP(plan, baseline))
  const required = budgets.reduce((sum, n) => sum + n, 0)
  const available = baseline.pools['Ordinary AP']
  if (required > available) {
    throw new Error(
      'These goals need at least ' +
        String(required) +
        ' unspent AP (' +
        plans.map((plan, i) => plan.tree.name + ': ' + String(budgets[i])).join(', ') +
        '). ' +
        String(available) +
        ' AP available at level ' +
        String(baseline.level) +
        ' (' +
        String(required - available) +
        ' short).'
    )
  }
  const tierFiveTree = o.goals.find((goal) => goal.node.tier === 5)?.tree.id ?? baseline.tierFive.heroic?.id
  const plan = (order: TreePlan[]) =>
    order.map((current, i) =>
      planTree(
        b,
        data,
        current,
        order.slice(i + 1).reduce((sum, other) => sum + minimumAP(other, baseline), 0),
        tierFiveTree,
        baseline.level
      )
    )
  const before = structuredClone(b.levels)
  const startingAbilities = b.abilities
  try {
    return plan(plans)
  } catch (error) {
    if (plans.length !== 2) throw error
    b.levels = before
    b.abilities = startingAbilities
    try {
      return plan([...plans].reverse())
    } catch {
      throw error
    }
  }
}

function planDraft(source: Build, data: Catalog, o: QuickStartOptions) {
  const b = startingBuild(source, data, o)
  const { baseline, plans } = planTrees(b, data, o)
  const training = planTraining(b, data, o, plans, baseline)
  const paths = purchaseGoalPaths(b, data, o, plans, baseline)
  const enhancementLevels = scheduleEnhancements(b, data, paths, baseline.level)
  const sheet = calculate(b, data, lastPlannedLevel(b))
  const issue = sheet.issues[0]
  if (issue) throw new Error('Level ' + String(issue.level) + ': ' + issue.reason)
  const feats = b.levels.flatMap((l, i) =>
    l.decisions.flatMap((d, index) =>
      d.kind === 'feat' && index >= source.levels[i].decisions.length
        ? [
            {
              level: i + 1,
              slot: d.slot,
              name: data.feats.get(d.id)?.name ?? 'Unknown feat',
              provisional: sheet.pending.some((p) => p.level === i + 1 && p.index === index)
            }
          ]
        : []
    )
  )
  return { build: b, training, feats, paths, enhancementLevels, sheet }
}

export function previewQuickStart(source: Build, data: Catalog, options: QuickStartOptions) {
  try {
    return planDraft(source, data, options)
  } catch (error) {
    if (!options.goals.length || !(options.primary || options.secondary)) throw error
    // Reserve prerequisite scores before maximizing the optional ability priorities.
    let abilities: Build['abilities']
    try {
      abilities = planDraft(source, data, { ...options, primary: null, secondary: null }).build.abilities
    } catch {
      throw error
    }
    if (!Object.keys(abilities).some((ability) => abilities[ability] > source.abilities[ability])) throw error
    return planDraft({ ...source, abilities }, data, options)
  }
}
