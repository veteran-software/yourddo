import { linkedRequirements } from './linkedRequirements'
import {
  type Catalog,
  type Class,
  type Index,
  type Change,
  type Feature,
  type Requirements,
  type Skill,
  resolveCasting
} from './catalog'
import {
  abilities,
  featSlots,
  maxUniversalTrees,
  ownedAbilityTome,
  effectiveTome,
  maxAbilityTome,
  maxSkillTome,
  type Build,
  type Decision,
  type Pool,
  type Slot
} from './model'

import { startingPointBuy, type PointBuy } from './pointBuy'

export function destinyPoints(fate: number, direct: number, tomes: number, level: number, data: Catalog) {
  const r = data.destinyRules
  if (level < r.fateBonusesMinimumCharacterLevel) return { permanent: 0, total: 0 }
  const permanent = Math.floor(fate / r.fatePointsPerDestinyPoint) + direct + tomes
  return {
    permanent,
    total:
      permanent +
      Math.max(0, Math.min(30, level) - 20) * r.destinyPointsPerEpicLevel +
      Math.max(0, level - 30) * r.destinyPointsPerLegendaryLevel
  }
}
function initial(b: Build, pointBuy: PointBuy, universalTrees: Set<number>) {
  return {
    level: 0,
    classes: new Map<number, number>(),
    pointBuy,
    universalTrees,
    stats: Object.fromEntries(pointBuy.rows.map((r) => [r.ability, r.score])),
    tomes: new Map<string, number>(),
    skillTomes: new Map<number, number>(),
    saves: { fortitude: 0, reflex: 0, will: 0 },
    bab: 0,
    feats: new Map<number, number>(),
    trainingClass: null as number | null,
    classOptions: [] as Class[],
    featOptions: new Map<Slot, Feature[]>(),
    provisionalSlots: new Set<Slot>(),
    abilityAvailable: false,
    automatic: new Map<number, number[]>(),
    sources: new Map<number, { feature: Feature; count: number }>(),
    skills: new Map<number, number>(),
    learned: [] as { classId: number; spellId: number; castingId: number; spellLevel: number; option?: number }[],
    granted: new Map<number, number>(),
    ranks: new Map<string, Extract<Decision, { kind: 'rank' }>>(),
    ownedChoices: new Set<number>(),
    spent: new Map<number, number>(),
    slotted: new Set<number>(),
    active: new Set<number>(),
    pools: { 'Ordinary AP': 0, 'Racial AP': b.racialAP, 'Universal AP': b.universalAP, 'Destiny Points': 0 } as Record<
      Pool,
      number
    >,
    fate: 0,
    permanent: 0,
    ordinarySpent: 0,
    pending: [] as { level: number; index: number; reason: string }[],
    issues: [] as { level: number; index: number; reason: string }[],
    totals: new Map<string, number>(),
    activeChanges: new Map<string, number>(),
    saveAbilities: { fortitude: 'Constitution', reflex: 'Dexterity', will: 'Wisdom' },
    coverage: new Set<string>()
  }
}
export type Sheet = ReturnType<typeof initial>
export function treeProblem(tree: Index, s: Sheet, b: Build, raceId: number | undefined, data: Catalog) {
  if (tree.kind === 'universal' && !s.universalTrees.has(tree.id))
    return 'Select ' + tree.name + ' as one of your three universal trees'
  if (tree.kind === 'epic-destiny' && s.level < data.destinyRules.fateBonusesMinimumCharacterLevel)
    return 'Destinies unlock at level ' + String(data.destinyRules.fateBonusesMinimumCharacterLevel)
  if (tree.classIds?.length && !tree.classIds.some((id) => s.classes.has(id)))
    return 'Requires ' + tree.classIds.map((id) => data.classes.get(id)?.name ?? id).join(' or ')
  if (tree.raceIds?.length && !tree.raceIds.includes(raceId ?? -1))
    return 'Requires ' + tree.raceIds.map((id) => data.races.get(id)?.name ?? id).join(' or ')
  if (tree.unlockedByRankIds?.length && !tree.unlockedByRankIds.some((id) => s.ownedChoices.has(id)))
    return 'Requires enhancement ' + tree.unlockedByRankIds.join(' or ')
  if (
    tree.kind !== 'universal' &&
    (tree.billingTokenId || tree.accountUnlockStatId || tree.characterUnlockStatId || tree.kind === 'epic-destiny') &&
    !b.unlocks.includes(tree.id)
  )
    return 'Confirm access to ' + tree.name + (tree.kind === 'epic-destiny' ? ' in Epic Destinies' : ' in Creation')
  if (
    [...s.spent.keys()].some(
      (id) => tree.excludedTreeIds?.includes(id) === true || data.trees.get(id)?.excludedTreeIds?.includes(tree.id)
    )
  )
    return 'Conflicts with an already purchased tree'
}
function ownedWeaponProficiency(f: Feature | undefined, s: Sheet, data: Catalog) {
  if (!f?.weaponType || !f.baseFeatId || !s.feats.has(f.baseFeatId)) return undefined
  const base = data.feats.get(f.baseFeatId)
  return base?.category === 'Proficiency' ? base : undefined
}
function prerequisite(
  p: Requirements | undefined,
  s: Sheet,
  species: number | undefined,
  data: Catalog,
  rosterClass?: Class
) {
  if (!p) return
  const owns = (id: number) =>
    s.feats.has(id) || s.ownedChoices.has(id) || !!ownedWeaponProficiency(data.feats.get(id), s, data)
  const names = (ids: number[]) => ids.map((id) => data.feats.get(id)?.name ?? 'choice ' + String(id)).join(', ')
  if (p.characterLevel && s.level < p.characterLevel) return 'Requires character level ' + String(p.characterLevel)
  if (p.classId && !s.classes.has(p.classId))
    return 'Requires ' + (data.classes.get(p.classId)?.name ?? String(p.classId))
  const classLevels = (id: number) =>
    s.classes.get(id) ?? (rosterClass?.baseClassId === id ? s.classes.get(rosterClass.id) : 0) ?? 0
  if (p.classLevels?.length && !p.classLevels.some((c) => classLevels(c.classId) >= c.level))
    return (
      'Requires ' +
      p.classLevels
        .map((c) => (data.classes.get(c.classId)?.name ?? String(c.classId)) + ' ' + String(c.level))
        .join(' or ')
    )
  if (p.atCreationOnly && s.level !== 1) return 'Available at creation only'
  if (p.allOfFeatIds?.some((id) => !owns(id))) return 'Requires ' + names(p.allOfFeatIds.filter((id) => !owns(id)))
  if (p.anyOfFeatIds?.length && !p.anyOfFeatIds.some(owns)) return 'Requires one of ' + names(p.anyOfFeatIds)
  if (p.excludedFeatIds?.some(owns)) return 'Excluded by ' + names(p.excludedFeatIds.filter(owns))
  if (
    (p.requiredSpeciesIds && !p.requiredSpeciesIds.includes(species ?? -1)) ||
    p.excludedSpeciesIds?.includes(species ?? -1)
  )
    return 'Species restriction'
  if (p.minimumAbilityScore && (s.stats[p.minimumAbilityScore.ability] ?? 0) < p.minimumAbilityScore.score)
    return 'Requires ' + p.minimumAbilityScore.ability + ' ' + String(p.minimumAbilityScore.score)
  if (p.baseAttackBonus && s.bab < p.baseAttackBonus) return 'Requires base attack bonus ' + String(p.baseAttackBonus)
  if (
    p.performRanks &&
    (s.skills.get([...data.skills.values()].find((k) => k.name === 'Perform')?.id ?? -1) ?? 0) < p.performRanks
  )
    return 'Requires ' + String(p.performRanks) + ' Perform ranks'
  const unknown = Object.keys(p).filter(
    (k) =>
      ![
        'characterLevel',
        'classId',
        'classLevels',
        'atCreationOnly',
        'allOfFeatIds',
        'anyOfFeatIds',
        'excludedFeatIds',
        'requiredSpeciesIds',
        'excludedSpeciesIds',
        'minimumAbilityScore',
        'baseAttackBonus',
        'performRanks'
      ].includes(k)
  )
  if (unknown.length)
    return (
      'Unverified prerequisite · ' +
      unknown.map((key) => key + ' ' + JSON.stringify(Object.entries(p).find(([name]) => name === key)?.[1])).join(', ')
    )
}
function source(s: Sheet, f: Feature, data: Catalog) {
  const previous = s.sources.get(f.id)
  s.sources.set(f.id, { feature: f, count: (previous?.count ?? 0) + 1 })
  for (const ref of f.grantedSpells ?? []) {
    if ('actionId' in ref) s.granted.set(ref.id, ref.actionId)
    else s.granted.set(ref.castingId, ref.spellId)
  }
  for (const effect of f.effects ?? [])
    if (effect.activation === 'OnAcquire' && effect.grantedFeatId) grant(s, effect.grantedFeatId, data)
}
function grant(s: Sheet, id: number, data: Catalog, progression = false) {
  // Progression rows can award another Pact Die or Lore rank; nested grants establish ownership.
  const f = data.feats.get(id)
  const count = s.feats.get(id) ?? 0
  if ((!progression && count > 0) || (f?.maxAcquisitions !== undefined && count >= f.maxAcquisitions)) return
  const levels = s.automatic.get(id) ?? []
  levels.push(Math.max(1, s.level))
  s.automatic.set(id, levels)
  s.feats.set(id, count + 1)
  if (f) source(s, f, data)
  else s.coverage.add('Missing granted feat ' + String(id))
}
export function skillTraining(s: Sheet, skill: Skill, data: Catalog) {
  if (s.level > 20 || s.trainingClass === null) return undefined
  if (
    skill.requiresAnyOwnedOrTrainingClassId &&
    !skill.requiresAnyOwnedOrTrainingClassId.some((id) => s.classes.has(id))
  )
    return undefined
  const classSkill = (id: number) => data.classes.get(id)?.classSkills?.some((v) => v.id === skill.id)
  const rules = data.skillRules
  return {
    ranks: s.skills.get(skill.id) ?? 0,
    gain: classSkill(s.trainingClass) ? rules.classSkillRanksPerPoint : rules.crossClassSkillRanksPerPoint,
    cap:
      (s.level + rules.classSkillCapLevelOffset) *
      ([...s.classes.keys()].some(classSkill) ? 1 : rules.crossClassSkillCapMultiplier)
  }
}
function featEligible(
  f: Feature & { file: string },
  slot: Slot,
  rowOptions: number[],
  racialOptions: number[],
  combat = false
) {
  if (f.hidden) return false
  if (slot === 'Class') return rowOptions.includes(f.id) || (combat && f.combatFeat === true && f.trainable === true)
  if (slot === 'Racial choice') return racialOptions.includes(f.id)
  if (!f.trainable) return false
  if (['Epic', 'Destiny', 'Legendary'].includes(slot))
    return f.file === 'feat/advancement/' + slot.toLowerCase() + '.json'
  return !['feat/advancement/', 'feat/class/', 'feat/race/', 'feat/past-life/'].some((prefix) =>
    f.file.startsWith(prefix)
  )
}
// A record ID cannot distinguish two options for a player. Hold back indistinguishable variants
// until the publisher identifies their training source. Existing builds keep their exact IDs.
function distinctFeatOptions(feats: Feature[], data: Catalog) {
  const variants = new Map<string, Feature[]>()
  for (const feat of feats) {
    const key = [feat.name, feat.description, featVariant(feat, data)].join('|')
    const same = variants.get(key) ?? []
    same.push(feat)
    variants.set(key, same)
  }
  return [...variants.values()].flatMap((group) => (group.length === 1 ? group : []))
}
export function featVariant(feat: Feature, data: Catalog) {
  const p = feat.prerequisites
  return [
    feat.category,
    p?.classId ? data.classes.get(p.classId)?.name : undefined,
    p?.minimumAbilityScore ? p.minimumAbilityScore.ability + ' ' + String(p.minimumAbilityScore.score) : undefined,
    p?.characterLevel ? 'Level ' + String(p.characterLevel) : undefined,
    p?.baseAttackBonus ? 'BAB ' + String(p.baseAttackBonus) : undefined,
    ...(p?.anyOfFeatIds?.map((id) => data.feats.get(id)?.name) ?? []),
    ...(p?.requiredSpeciesIds?.flatMap((id) =>
      [...data.races.values()].filter((r) => r.speciesId === id).map((r) => r.name)
    ) ?? []),
    ...(p?.classLevels?.map((c) => (data.classes.get(c.classId)?.name ?? 'Class') + ' ' + String(c.level)) ?? []),
    ...(p?.allOfFeatIds?.map((id) => data.feats.get(id)?.name) ?? [])
  ]
    .filter(Boolean)
    .join(' · ')
}
const alignments = ['Lawful Good', 'Neutral Good', 'Chaotic Good', 'Lawful Neutral', 'True Neutral', 'Chaotic Neutral']
function alignmentProblem(cls: Class, alignment: string, data: Catalog) {
  const rules = cls.trainingRestrictions ?? data.classes.get(cls.baseClassId ?? -1)?.trainingRestrictions
  const traits = new Set(alignment.split(' '))
  const restriction = rules?.find(
    (rule) =>
      rule.requiresAll?.some((t) => !traits.has(t)) === true ||
      rule.excludesCombination?.every((t) => traits.has(t)) === true
  )
  if (restriction)
    return (
      cls.name +
      (restriction.requiresAll
        ? ' requires ' + restriction.requiresAll.join(' ')
        : ' excludes ' + (restriction.excludesCombination ?? []).join(' '))
    )
}
export function eligibleAlignments(b: Build, data: Catalog) {
  const iconic = data.classes.get(b.iconicId ?? -1)
  const ids = new Set(
    b.levels.slice(0, 20).map((level, i) => (i === 0 ? iconic?.startingClassId : undefined) ?? level.classId)
  )
  const classes = [...ids].flatMap((id) => {
    const cls = data.classes.get(id ?? -1)
    return cls ? [cls] : []
  })
  return alignments.filter((a) => classes.every((cls) => !alignmentProblem(cls, a, data)))
}
function classProblem(cls: Class, alignment: string, s: Sheet, data: Catalog) {
  const reason = alignmentProblem(cls, alignment, data)
  if (reason) return reason
  if (s.classes.has(cls.id)) return
  const sameBase = [...s.classes.keys()].some(
    (id) => (data.classes.get(id)?.baseClassId ?? id) === (cls.baseClassId ?? cls.id)
  )
  if (sameBase || s.classes.size >= 3) return 'Incompatible multiclass selection'
}
export function rankPurchase(d: Extract<Decision, { kind: 'rank' }>, s: Sheet, b: Build, data: Catalog) {
  const race = data.races.get(data.classes.get(b.iconicId ?? -1)?.raceId ?? b.raceId ?? -1)
  const tree = data.trees.get(d.tree)
  if (!tree) return 'Tree record unavailable'
  const err = treeProblem(tree, s, b, race?.id, data)
  if (err) return err
  const node = tree.nodes.find((n) => n.location === d.location)
  const key = String(d.tree) + '/' + String(d.location)
  const rank = (s.ranks.get(key)?.rank ?? 0) + 1
  const choice = node?.ranks.find((v) => v.rank === d.rank)?.choices.find((c) => c.id === d.choice)
  if (!node || !choice || rank !== d.rank) return 'Requires the previous rank in ' + (node?.name ?? 'this cell')
  if ((s.spent.get(tree.id) ?? 0) < (node.pointsSpentInTree ?? 0))
    return 'Requires ' + String(node.pointsSpentInTree) + ' points already spent in ' + tree.name
  for (const link of linkedRequirements(tree, node, rank)) {
    if ((s.ranks.get(String(tree.id) + '/' + String(link.location))?.rank ?? 0) < link.rank)
      return 'Requires ' + link.name + ' rank ' + String(link.rank)
  }
  const req = prerequisite(choice.prerequisites, s, race?.speciesId, data)
  if (req) return req
  const epic = tree.kind === 'epic-destiny'
  if (epic && !s.slotted.has(tree.id)) return 'Slot this destiny first'
  if (
    epic !== (d.pool === 'Destiny Points') ||
    (d.pool === 'Racial AP' && tree.kind !== 'race') ||
    (d.pool === 'Universal AP' && tree.kind !== 'universal')
  )
    return 'Point pool is incompatible with this tree'
  const cost = epic ? choice.destinyPointCost : choice.apCost
  if (cost === undefined) return 'Unpublished purchase cost'
  if (d.pool !== 'Ordinary AP' && s.pools[d.pool] < cost)
    return 'Requires ' + String(cost) + ' ' + d.pool + ' from confirmed awards'
  if (choice.maxAcquisitions !== undefined && (s.sources.get(choice.id)?.count ?? 0) >= choice.maxAcquisitions)
    return 'Maximum acquisitions reached'
  return { tree, key, choice, cost }
}
export function destinyUnlockCount(b: Build, data: Catalog) {
  const roster = [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny')
  const confirmed = roster.filter((t) => b.unlocks.includes(t.id)).length
  return Math.min(roster.length, Math.max(confirmed, b.unlockedDestinyCount ?? 0))
}

// Older saves used the same list for Fate unlocks and displayed trees. Keep trained trees visible first.
export function plannedDestinies(b: Build, data: Catalog, slotted: Set<number>) {
  const unlocked = b.unlocks.filter((id) => data.treeIndex.get(id)?.kind === 'epic-destiny')
  return [...new Set([...unlocked.filter((id) => slotted.has(id)), ...unlocked])].slice(
    0,
    data.destinyRules.maxSlottedTrees
  )
}
export function calculate(
  b: Build,
  data: Catalog,
  until = b.levels.length,
  verifiedOnly = false,
  listTraining = false
) {
  const iconic = b.iconicId === null ? undefined : data.classes.get(b.iconicId)
  const race = data.races.get(iconic?.raceId ?? b.raceId ?? -1)
  // Saves predating tree selection retain their first three purchased universal trees.
  const selected =
    b.universalTrees ?? b.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : [])))
  const universals = [...new Set(selected.filter((id) => data.treeIndex.get(id)?.kind === 'universal'))].slice(
    0,
    maxUniversalTrees
  )
  const s = initial(b, startingPointBuy(b, race, iconic), new Set(universals))
  for (const f of race?.grantedFeats ?? []) grant(s, f.id, data)
  const ownedTomes = Object.fromEntries(abilities.map((a) => [a, ownedAbilityTome(b, a)]))
  function applyAbilityTomes() {
    for (const ability of abilities) {
      const bonus = effectiveTome(ownedTomes[ability], s.level)
      s.stats[ability] += bonus - (s.tomes.get(ability) ?? 0)
      s.tomes.set(ability, bonus)
    }
  }
  let epicLives = 0
  for (const id of b.pastLives) {
    const f = data.feats.get(id)
    if (!f?.file.startsWith('feat/past-life/') || (s.feats.get(id) ?? 0) >= (f.maxAcquisitions ?? 1)) {
      s.issues.push({ level: 1, index: -1, reason: 'Invalid past life ' + String(id) })
      continue
    }
    s.feats.set(id, (s.feats.get(id) ?? 0) + 1)
    source(s, f, data)
    if (f.category === 'Epic Past Lives' && id !== 1879201601) epicLives++
  }
  const r = data.destinyRules
  s.fate =
    b.inherentFate +
    destinyUnlockCount(b, data) * r.fatePointsPerDestinyUnlock +
    Math.floor(epicLives / r.epicReincarnationsPerFatePoint)
  const levels = b.levels.slice(0, until)
  const lastPlanned = levels.reduce((last, l, i) => (l.classId !== null || l.decisions.length ? i : last), -1)
  for (const [i, l] of levels.entries()) {
    s.level = i + 1
    if (i > 0) applyAbilityTomes()
    const fail = (reason: string, index = -1) => s.issues.push({ level: s.level, index, reason })
    if (!race && i === 0 && lastPlanned >= 0) fail('Select a race')
    const cls = data.classes.get((i === 0 ? iconic?.startingClassId : undefined) ?? l.classId ?? -1)
    const classLevel = (s.classes.get(cls?.id ?? -1) ?? 0) + 1
    const row = cls?.classLevels?.find((v) => v.level === classLevel)
    if (listTraining && s.level === levels.length && i < 20) {
      s.classOptions = [...data.classes.values()].filter(
        (c) => c.kind !== 'iconic' && !classProblem(c, b.alignment, s, data)
      )
    }
    const problem = cls && classProblem(cls, b.alignment, s, data)
    let trained = false
    if (i < 20) {
      if (!cls || !row) {
        if (i <= lastPlanned) fail('Select a class with a published progression row')
      } else if (problem) fail(problem)
      else {
        trained = true
        s.classes.set(cls.id, classLevel)
        for (const f of row.grantedFeats ?? []) grant(s, f.id, data, true)
      }
    }
    if (i >= 20 && [...s.classes.values()].reduce((a, n) => a + n, 0) === 20) {
      const epic = s.level <= 30
      grant(s, epic ? 1879206904 : 1879281084, data, true) // Epic or Legendary Power.
      if (epic) grant(s, 1879162415, data, true) // Epic Skills.
      if (s.level % 2 === 0) grant(s, epic ? 1879274152 : 1879281083, data, true) // Epic or Legendary Knowledge.
    }
    s.trainingClass = trained && cls ? cls.id : null
    s.bab = 0
    for (const k of ['fortitude', 'reflex', 'will'] as const) s.saves[k] = race?.saveModifiers?.[k] ?? 0
    for (const [id, n] of s.classes) {
      const cur = data.classes.get(id)?.classLevels?.find((v) => v.level === n)
      if (cur) {
        s.bab += cur.baseAttackBonus
        for (const k of ['fortitude', 'reflex', 'will'] as const) s.saves[k] += cur[k]
      }
    }
    const direct = Math.max(Math.floor(epicLives / r.epicPastLivesPerCompletionistPoint), s.feats.get(1879201601) ?? 0)
    const dp = destinyPoints(s.fate, direct, b.destinyTomes, s.level, data)
    s.permanent = dp.permanent
    s.pools['Destiny Points'] =
      dp.total - [...s.spent].reduce((v, [id, n]) => v + (data.treeIndex.get(id)?.kind === 'epic-destiny' ? n : 0), 0)
    // Common level awards follow the DDO manual and U29/U69 progression; see the package gap report.
    const remaining: Partial<Record<Slot | 'Ability increases', number>> = {
      General: Number(s.level === 1 || s.level % 3 === 0),
      Destiny: Number(s.level >= 22 && (s.level - 22) % 3 === 0),
      Legendary: Number(s.level === 30),
      'Creation bonus': i === 0 ? (race?.bonusFeatsAtCreation ?? 0) : 0,
      'Ability increases': Number(s.level % 4 === 0)
    }
    if (trained && (row?.awardsBonusFeat || row?.awardsCombatFeat)) remaining.Class = 1
    const roster = trained ? (row?.featOptions?.map((f) => f.id) ?? []) : []
    // The chosen pact or domain determines later awards in these rows.
    const automaticRoster =
      (cls?.id === 1879098842 && classLevel > 1) ||
      ((cls?.id === 1879048301 || cls?.baseClassId === 1879048301) && [5, 9, 14].includes(classLevel))
    if (automaticRoster) {
      for (const id of roster) {
        const f = data.feats.get(id)
        if (f && !prerequisite(f.prerequisites, s, race?.speciesId, data, cls)) grant(s, id, data, true)
      }
    }
    const classOptions = automaticRoster ? [] : roster
    const racialOptions = i === 0 ? (race?.racialFeatOptions?.map((f) => f.id) ?? []) : []
    s.provisionalSlots.clear()
    if (remaining.Class === undefined && classOptions.length) s.provisionalSlots.add('Class')
    if (racialOptions.length) s.provisionalSlots.add('Racial choice')
    const poolFor = (slot: Slot) => (slot === 'Epic' ? 'General' : slot)
    function featProblem(f: Feature & { file: string }, slot: Slot) {
      if (!race || !s.classes.size || (i < 20 && !trained)) return 'Choose a race and train a class first'
      if (
        (slot === 'Epic' && s.level < 21) ||
        !featEligible(f, slot, classOptions, racialOptions, trained && row?.awardsCombatFeat)
      )
        return 'Unavailable for this feat slot'
      if (s.automatic.get(f.id)?.includes(s.level)) return 'Automatically granted at this level'
      const proficiency = ownedWeaponProficiency(f, s, data)
      if (proficiency) return 'Already covered by ' + proficiency.name
      if (f.maxAcquisitions !== undefined && (s.feats.get(f.id) ?? 0) >= f.maxAcquisitions)
        return 'Maximum acquisitions reached'
      const req = prerequisite(
        f.prerequisites,
        s,
        race.speciesId,
        data,
        slot === 'Class' && classOptions.includes(f.id) ? cls : undefined
      )
      if (req) return req
      if (remaining[poolFor(slot)] === 0) {
        return s.provisionalSlots.has(slot)
          ? 'Additional picks require a published ' + slot.toLowerCase() + ' award count'
          : 'No remaining ' + slot.toLowerCase() + ' slots'
      }
    }
    let decisionIndex = 0
    const pending = (reason: string) => {
      s.pending.push({ level: s.level, index: decisionIndex, reason })
      return verifiedOnly ? reason : undefined
    }
    const spend = (key: Slot | 'Ability increases' | 'Skill points' | 'Learned spells') => {
      if (key === 'Learned spells' || key === 'Skill points')
        return pending('Missing published ' + key.toLowerCase() + ' award for this level')
      const pool = key === 'Ability increases' ? key : poolFor(key)
      const count = remaining[pool]
      if (count === undefined) {
        const reason = pending('Missing published ' + key.toLowerCase() + ' award count for this level')
        if (!reason) remaining[pool] = 0
        return reason
      }
      if (count <= 0) return 'No remaining ' + key.toLowerCase() + ' slots'
      remaining[pool] = count - 1
    }
    function apply(d: Decision): string | undefined {
      switch (d.kind) {
        case 'tome': {
          if (d.bonus > maxAbilityTome) return 'Ability tomes are capped at +8'
          if (d.bonus < ownedTomes[d.ability]) return 'Tome bonus is below the existing inherent bonus'
          ownedTomes[d.ability] = d.bonus
          if (i > 0) applyAbilityTomes()
          return
        }
        case 'ability': {
          const err = spend('Ability increases')
          if (err) return err
          s.stats[d.ability]++
          return
        }
        case 'skill': {
          if (s.level > 20) return 'Skill training ends at level 20'
          const skill = data.skills.get(d.id)
          if (!trained || !cls || !skill) return 'Requires a trained class and catalog skill'
          const training = skillTraining(s, skill, data)
          if (!training)
            return (
              'Requires ' +
              (skill.requiresAnyOwnedOrTrainingClassId ?? []).map((id) => data.classes.get(id)?.name ?? id).join(' or ')
            )
          const ranks = training.ranks + d.points * training.gain
          if (ranks > training.cap) return 'Exceeds rank cap ' + String(training.cap)
          const err = spend('Skill points')
          if (err) return err
          s.skills.set(d.id, ranks)
          return
        }
        case 'feat': {
          const f = data.feats.get(d.id)
          if (!f) return 'Unknown feat'
          const err = featProblem(f, d.slot) ?? spend(d.slot)
          if (err) return err
          s.feats.set(f.id, (s.feats.get(f.id) ?? 0) + 1)
          source(s, f, data)
          return
        }
        case 'spell': {
          const book = cls?.spellcasting && data.books.get(cls.spellcasting.spellbookFile)
          const spell = resolveCasting(data, d)
          const group =
            book &&
            Object.entries(book.spellsByLevel).find(([, refs]) =>
              refs.some((ref) => ref.castingId === d.castingId && ref.spellId === d.spellId)
            )
          if (!trained || !cls || !book || !spell || !group) return 'Casting is outside this class spellbook'
          const tier = Number(group[0]),
            slots = book.slotsByClassLevel?.[classLevel - 1]?.[tier]
          if (slots === undefined || slots < 0)
            return 'Spell level ' + String(tier) + ' unavailable at ' + cls.name + ' ' + String(classLevel)
          if (s.granted.has(d.castingId)) return 'Casting already granted'
          if (s.learned.some((v) => v.classId === cls.id && v.castingId === d.castingId))
            return 'Casting already learned'
          if (
            d.option &&
            !spell.castingChoices?.some((v) => v.spellId === d.option?.spellId && v.castingId === d.option.castingId)
          )
            return 'Invalid summon choice for this casting'
          const known = book.knownSpellsByClassLevel?.[classLevel - 1]?.[tier]
          if (known === undefined) {
            const err = spend('Learned spells')
            if (err) return err
          } else if (s.learned.filter((v) => v.classId === cls.id && v.spellLevel === tier).length >= known)
            return 'Known-spell limit ' + String(known)
          s.learned.push({ ...d, classId: cls.id, spellLevel: tier, option: d.option?.castingId })
          return
        }
        case 'slotTree':
          if (s.level < r.fateBonusesMinimumCharacterLevel)
            return 'Requires character level ' + String(r.fateBonusesMinimumCharacterLevel)
          if (data.treeIndex.get(d.tree)?.kind !== 'epic-destiny' || !b.unlocks.includes(d.tree))
            return 'Confirm access to this destiny in Epic Destinies'
          if (s.slotted.has(d.tree)) return 'Destiny already slotted'
          if (s.slotted.size >= r.maxSlottedTrees) return 'Maximum ' + String(r.maxSlottedTrees) + ' slotted destinies'
          s.slotted.add(d.tree)
          return
        case 'rank': {
          const purchase = rankPurchase(d, s, b, data)
          if (typeof purchase === 'string') return purchase
          const { tree, key, choice, cost } = purchase
          if (d.pool === 'Ordinary AP') {
            const unresolved = pending('Heroic AP earning schedule unpublished')
            if (unresolved) return unresolved
            s.ordinarySpent += cost
          } else s.pools[d.pool] -= cost
          s.spent.set(tree.id, (s.spent.get(tree.id) ?? 0) + cost)
          s.ranks.set(key, d)
          s.ownedChoices.add(choice.id)
          source(s, choice, data)
          return
        }
        case 'toggle': {
          const f = s.sources.get(d.id)?.feature
          if (!f || (!f.toggleStatId && f.abilityType !== 'destinyMantle'))
            return 'Requires the purchased stance or mantle'
          if (
            d.active &&
            f.abilityType === 'destinyMantle' &&
            !s.active.has(d.id) &&
            [...s.active].filter((id) => s.sources.get(id)?.feature.abilityType === 'destinyMantle').length >=
              r.maxActiveMantles
          )
            return 'Deactivate the current mantle first'
          if (d.active) s.active.add(d.id)
          else s.active.delete(d.id)
          return
        }
      }
    }
    l.decisions.forEach((d, index) => {
      decisionIndex = index
      const reason = apply(d)
      if (reason) fail(reason, index)
    })
    if (listTraining && s.level === levels.length) {
      s.abilityAvailable = remaining['Ability increases'] === 1
      for (const slot of featSlots) {
        if (remaining[poolFor(slot)] === 0 || (slot === 'Epic' && s.level < 21)) continue
        const eligible = [...data.feats.values()].filter((feat) => !featProblem(feat, slot))
        const options = distinctFeatOptions(eligible, data)
        if (options.length) s.featOptions.set(slot, options)
      }
    }
    if (i === 0) applyAbilityTomes()
  }
  summarize(s, false)
  const passive = new Map(s.totals)
  s.totals.clear()
  summarize(s, true)
  for (const [name, value] of s.totals) {
    const delta = value - (passive.get(name) ?? 0)
    if (delta) s.activeChanges.set(name, delta)
  }
  for (const [key, owned] of Object.entries(b.skillTomes)) {
    const id = Number(key)
    const skill = data.skills.get(id)
    if (!skill) {
      s.coverage.add('Unknown skill tome ' + key)
      continue
    }
    const bonus = effectiveTome(Math.min(owned, maxSkillTome), s.level)
    if (bonus > 0) {
      s.skillTomes.set(id, bonus)
      s.totals.set(skill.name, (s.totals.get(skill.name) ?? 0) + bonus)
    }
  }
  for (const a of abilities) s.stats[a] += s.totals.get(a) ?? 0
  for (const [save, label] of [
    ['will', 'Will Save'],
    ['fortitude', 'Fortitude Save'],
    ['reflex', 'Reflex Save']
  ] as const) {
    s.saves[save] += Math.floor((s.stats[s.saveAbilities[save]] - 10) / 2) + (s.totals.get(label) ?? 0)
  }
  return s
}
// Compare the surviving decisions by identity. Removing a rank shifts later indices on the same level.
export function removalBlocker(next: Build, current: Build, before: Sheet, data: Catalog) {
  const existing = new Set(before.issues.map((i) => current.levels[i.level - 1].decisions[i.index]))
  for (const issue of calculate(next, data).issues) {
    const decision = next.levels[issue.level - 1].decisions[issue.index]
    if (decision && !existing.has(decision)) return { decision, level: issue.level, reason: issue.reason }
  }
}
function summarize(s: Sheet, includeActive: boolean) {
  const typed = new Map<string, Map<string, number>>()
  function change(f: Feature, c: Change, count: number, active = false) {
    if (c.operation === 'ReplaceAbilityModifier' && c.toAbility && c.fromAbility) {
      for (const [key, ability] of Object.entries(s.saveAbilities)) {
        if (c.displayName === key.charAt(0).toUpperCase() + key.slice(1) + ' Save' && ability === c.fromAbility)
          s.saveAbilities[key as keyof Sheet['saveAbilities']] = c.toAbility
      }
      return
    }
    if (c.operation === 'LogicalOr' && typeof c.value === 'number') {
      const key = c.displayName ?? 'Stat ' + String(c.statId)
      s.totals.set(key, (s.totals.get(key) ?? 0) | c.value)
      return
    }
    if (
      typeof c.value !== 'number' ||
      c.unitNeedsReview ||
      c.weaponGroup ||
      c.whileWearing ||
      c.doesNotStackWith ||
      c.valueFrom ||
      !['Add', 'Multiply'].includes(c.operation ?? (active ? 'Add' : ''))
    ) {
      s.coverage.add(f.name + ' · conditional or unverified modifier')
      return
    }
    const label =
      (c.displayName ?? 'Stat ' + String(c.statId)) +
      (c.unit === 'percent'
        ? c.percentBasis === 'percentagePoints'
          ? ' (percentage points)'
          : ' (%)'
        : c.unit === 'multiplier'
          ? ' (×)'
          : '')
    const value = c.value + (c.perCharacterLevel ?? 0) * s.level + (c.perBaseAttackBonus ?? 0) * s.bab
    if (c.operation === 'Multiply') {
      s.totals.set(label, (s.totals.get(label) ?? 1) * value ** count)
      return
    }
    if (c.bonusType && !['Untyped', 'Stacking'].includes(c.bonusType)) {
      const bonuses = typed.get(label) ?? new Map<string, number>()
      const key = c.bonusType + (value < 0 ? ' penalty' : '')
      bonuses.set(key, value < 0 ? Math.min(bonuses.get(key) ?? 0, value) : Math.max(bonuses.get(key) ?? 0, value))
      typed.set(label, bonuses)
    } else s.totals.set(label, (s.totals.get(label) ?? 0) + value * count)
  }
  for (const { feature: f, count } of s.sources.values()) {
    if (
      f.descriptionOnlyMechanics ||
      f.conditionalEffects?.length ||
      f.effects?.some((e) => e.procs?.length) ||
      f.attackFormFeatIds ||
      f.requiredStanceStatId
    )
      s.coverage.add(f.name + ' · see description for conditional or partial mechanics')
    if (f.requiredStanceStatId || f.attackFormFeatIds) continue
    const toggle = Boolean(f.toggleStatId) || f.abilityType === 'destinyMantle'
    if (toggle && (!includeActive || !s.active.has(f.id))) continue
    for (const c of f.statChanges ?? []) change(f, c, count)
    for (const e of f.effects ?? []) {
      if (e.activation === 'OnExecution' && toggle && s.active.has(f.id))
        for (const c of e.enchantments ?? [])
          if (c.displayName && !f.statChanges?.some((v) => v.displayName === c.displayName && v.value === c.value))
            change(f, c, count, true)
    }
  }
  for (const [label, group] of typed)
    s.totals.set(label, (s.totals.get(label) ?? 0) + [...group.values()].reduce((a, b) => a + b, 0))
}
