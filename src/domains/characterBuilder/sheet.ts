import {
  completionistIds,
  epicCompletionist,
  heroicCompletionist,
  pastLifeProgress,
  racialCompletionist
} from './pastLives'
import { epicKiBonus } from './coreStats'
import { linkedRequirements } from './linkedRequirements'
import {
  heroicDurabilityId,
  barbarianRageId,
  greaterRageId,
  isSheetToggle,
  stancesConflict,
  type Catalog,
  type Class,
  type ClassLevel,
  type Book,
  type Race,
  type Tree,
  type TreeNode,
  type Index,
  type Change,
  type Feature,
  type Named,
  type Requirements,
  type Skill,
  rankCost,
  requirementName,
  resolveCasting
} from './catalog'
import {
  abilities,
  featSlots,
  lastPlannedLevel,
  trainedCharacterLevel,
  maxClassTrees,
  maxUniversalTrees,
  ownedAbilityTome,
  effectiveTome,
  reaperUnlockLevel,
  maxAbilityTome,
  maxSkillTome,
  pointTomeBonuses,
  type Build,
  type TreeSelection,
  type Decision,
  type Pool,
  type Level,
  type Slot
} from './model'

import { startingPointBuy, type PointBuy } from './pointBuy'

export function destinyPoints(fate: number, direct: number, tomes: number, level: number, data: Catalog) {
  const r = data.destinyRules
  if (level < r.fateBonusesMinimumCharacterLevel) return { permanent: 0, total: 0 }
  const permanent = Math.floor(fate / r.fatePointsPerDestinyPoint) + direct + tomes
  // Epic plans include the rank awards earned during the selected level, including levels 20 and 30.
  const epicLevels = Math.max(0, Math.min(30, level) - r.fateBonusesMinimumCharacterLevel + 1)
  return {
    permanent,
    total:
      permanent + epicLevels * r.destinyPointsPerEpicLevel + Math.max(0, level - 30) * r.destinyPointsPerLegendaryLevel
  }
}
interface ModifierContribution {
  name: string
  detail?: string
  value: number
  bonusType?: string
  mediumArmor?: boolean
}

interface TreeSpellSource {
  tree: Index
  choice: Named
  rank?: number
}
interface GrantedSpell {
  spellId: number
  origin?: TreeSpellSource
}

function initial(b: Build, pointBuy: PointBuy, universalTrees: Set<number>) {
  const tomes = pointTomeBonuses(b)
  return {
    level: 0,
    classHP: { heroic: 0, postHeroic: 0, styleBonus: 0, stylePercent: 0, subtotal: 0 },
    startingParameters: new Map<number, number>(),
    combatChance: { offhand: 0, strikethrough: 0 },
    alignment: b.alignment,
    skillPointBudget: 0,
    skillPointsRemaining: 0,
    baseSaves: { fortitude: 0, reflex: 0, will: 0 },
    capstone: null as Index | null,
    classes: new Map<number, number>(),
    trainedClassByLevel: new Map<number, number>(),
    pointBuy,
    universalTrees,
    classTrees: [] as number[],
    stats: Object.fromEntries(pointBuy.rows.map((r) => [r.ability, r.score])),
    tomes: new Map<string, number>(),
    skillTomes: new Map<number, number>(),
    modifierSources: new Map<string, ModifierContribution[]>(),
    saves: { fortitude: 0, reflex: 0, will: 0 },
    bab: 0,
    feats: new Map<number, number>(),
    trainingClass: null as number | null,
    classOptions: [] as Class[],
    featOptions: new Map<Slot, Feature[]>(),
    provisionalSlots: new Set<Slot>(),
    abilityAvailable: false,
    incompleteLevels: new Map<number, string[]>(),
    automatic: new Map<number, number[]>(),
    sources: new Map<number, { feature: Feature; count: number; treeName?: string; treeRank?: number }>(),
    skills: new Map<number, number>(),
    skillPointsSpent: new Map<number, number>(),
    learnedAtLevelStart: 0,
    learned: [] as { classId: number; spellId: number; castingId: number; spellLevel: number }[],
    granted: new Map<number, GrantedSpell[]>(),
    descriptionSLAs: new Map<number, TreeSpellSource & { description: string }>(),
    tierFive: { heroic: null, destiny: null } as Record<'heroic' | 'destiny', Index | null>,
    ranks: new Map<string, Extract<Decision, { kind: 'rank' }>>(),
    ownedChoices: new Set<number>(),
    spent: new Map<number, number>(),
    slotted: new Set<number>(),
    active: new Set<number>(),
    pools: {
      'Ordinary AP': 0,
      'Racial AP': tomes.racial,
      'Universal AP': tomes.universal,
      'Destiny Points': 0,
      'Reaper Points': 0
    } as Record<Pool, number>,
    fate: 0,
    permanent: 0,
    destinyPointBudget: 0,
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

export function skillScore(s: Pick<Sheet, 'skills' | 'stats' | 'totals' | 'modifierSources'>, skill: Skill) {
  const ranks = s.skills.get(skill.id) ?? 0
  const usable = skill.canUseUntrained || ranks > 0
  const abilityModifier = Math.floor(((s.stats[skill.keyAbility] ?? 10) - 10) / 2)
  const bonuses = s.totals.get(skill.name) ?? 0
  const breakdown: ModifierContribution[] = [
    { name: 'Trained ranks', value: ranks },
    ...(usable ? [{ name: skill.keyAbility + ' modifier', value: abilityModifier }] : []),
    ...(s.modifierSources.get(skill.name) ?? [])
  ]
  return { abilityModifier, breakdown, total: usable ? ranks + abilityModifier + bonuses : null }
}

export function destinyLevelProblem(s: Sheet, data: Catalog) {
  const unlock = data.destinyRules.fateBonusesMinimumCharacterLevel
  if (s.level < unlock) return 'Destinies unlock at level ' + String(unlock)
  if (trainedCharacterLevel(s) < unlock)
    return 'Train ' + String(Math.min(unlock, 20)) + ' heroic class levels to unlock Epic Destinies.'
}

export function treeProblem(
  tree: Index,
  s: Sheet,
  b: Build,
  raceId: number | undefined,
  data: Catalog,
  refundingTree?: number | null
) {
  if (tree.kind === 'reaper' && trainedCharacterLevel(s) < reaperUnlockLevel)
    return 'Reaper Points unlock at level ' + String(reaperUnlockLevel)
  if (tree.kind === 'universal' && refundingTree === undefined && !s.universalTrees.has(tree.id))
    return 'Select ' + tree.name + ' as one of your three universal trees'
  if (tree.kind === 'epic-destiny') {
    const reason = destinyLevelProblem(s, data)
    if (reason) return reason
  }

  const ownership = treeOwnershipProblem(tree, s, raceId, data)
  if (ownership) return ownership
  if (
    tree.kind !== 'universal' &&
    (tree.billingTokenId || tree.accountUnlockStatId || tree.characterUnlockStatId || tree.kind === 'epic-destiny') &&
    !b.unlocks.includes(tree.id)
  )
    return 'Confirm access to ' + tree.name + (tree.kind === 'epic-destiny' ? ' in Epic Destinies' : ' in Creation')
  const conflict = [...s.spent.keys()].find(
    (id) =>
      id !== refundingTree &&
      (tree.excludedTreeIds?.includes(id) === true || data.trees.get(id)?.excludedTreeIds?.includes(tree.id))
  )
  if (conflict !== undefined) return 'Conflicts with ' + (data.treeIndex.get(conflict)?.name ?? 'another purchased tree')
}
function treeOwnershipProblem(tree: Index, s: Sheet, raceId: number | undefined, data: Catalog) {
  if (tree.classIds?.length && !tree.classIds.some((id) => s.classes.has(id)))
    return 'Requires ' + tree.classIds.map((id) => data.classes.get(id)?.name ?? 'a qualifying class').join(' or ')
  if (tree.raceIds?.length && !tree.raceIds.includes(raceId ?? -1))
    return 'Requires ' + tree.raceIds.map((id) => data.races.get(id)?.name ?? 'a qualifying race').join(' or ')
  if (tree.unlockedByRankIds?.length && !tree.unlockedByRankIds.some((id) => s.ownedChoices.has(id)))
    return 'Requires enhancement ' + tree.unlockedByRankIds.map(id => requirementName(id, data)).join(' or ')
}

function ownedWeaponProficiency(f: Feature | undefined, s: Sheet, data: Catalog) {
  if (!f?.weaponType || !f.baseFeatId || !s.feats.has(f.baseFeatId)) return undefined
  const base = data.feats.get(f.baseFeatId)
  return base?.category === 'Proficiency' ? base : undefined
}
// These exported DoesNotContain predicates are paired with a duplicate unsigned trait entry.
const alignmentTraits = new Map([
  [128, 'Lawful'],
  [4194304, 'Good'],
  [262144, 'Chaotic']
])
function excludedAlignment(rule: NonNullable<Requirements['rules']>[number]) {
  if (rule.testedPropertyId === 268438206 && rule.operation === 'DoesNotContain' && typeof rule.value === 'number')
    return alignmentTraits.get(rule.value)
}
function featAlignmentProblem(p: Requirements | undefined, alignment: string) {
  for (const rule of p?.rules ?? []) {
    const trait = excludedAlignment(rule)
    if (trait && alignment.split(' ').includes(trait)) return 'Excludes ' + trait + ' alignment'
  }
}
export function ownsPrerequisite(id: number, s: Sheet, data: Catalog) {
  const feat = data.feats.get(id)
  // Celestial Spirit requires the passive record of the purchased Aura of Menace core.
  const ownedPassive = id === 1879212842 && feat?.baseFeatId !== undefined && s.ownedChoices.has(feat.baseFeatId)
  return s.feats.has(id) || s.ownedChoices.has(id) || ownedPassive || !!ownedWeaponProficiency(feat, s, data)
}
function prerequisite(
  p: Requirements | undefined,
  s: Sheet,
  species: number | undefined,
  data: Catalog,
  eligibleClassIds: readonly number[] = []
) {
  if (!p) return
  if (p.characterLevel && trainedCharacterLevel(s) < p.characterLevel)
    return 'Requires character level ' + String(p.characterLevel)

  return (
    classRequirement(p, s, data, eligibleClassIds) ??
    featAlignmentProblem(p, s.alignment) ??
    trainingRequirement(p, s, data) ??
    speciesRequirement(p, species, data) ??
    statRequirement(p, s) ??
    unpublishedRequirement(p)
  )
}
function classRequirement(p: Requirements, s: Sheet, data: Catalog, eligibleClassIds: readonly number[]) {
  // A published class option can require base-class levels while explicitly admitting its archetype.
  const classLevels = (id: number) => {
    const direct = s.classes.get(id)
    if (direct !== undefined) return direct
    for (const classId of eligibleClassIds) {
      const level = s.classes.get(classId)
      if (level && data.classes.get(classId)?.baseClassId === id) return level
    }
    return 0
  }
  if (p.classId && !classLevels(p.classId))
    return 'Requires ' + (data.classes.get(p.classId)?.name ?? 'a qualifying class')
  const requiredLevels = p.classLevels
  if (requiredLevels?.length && !requiredLevels.some((c) => classLevels(c.classId) >= c.level)) {
    const levels = (actual: boolean) =>
      requiredLevels.map(
        (c) =>
          (data.classes.get(c.classId)?.name ?? 'a qualifying class') +
          ' ' +
          String(actual ? classLevels(c.classId) : c.level)
      )
    return (
      'Requires ' +
      levels(false).join(' or ') +
      '. This build has ' +
      levels(true).join(', ') +
      ' at level ' +
      String(s.level) +
      '.'
    )
  }
}

function trainingRequirement(p: Requirements, s: Sheet, data: Catalog) {
  const owns = (id: number) => ownsPrerequisite(id, s, data)
  const names = (ids: number[]) => [...new Set(ids.map((id) => requirementName(id, data)))].join(', ')
  if (p.atCreationOnly && s.level !== 1) return 'Available at creation only'
  if (p.allOfFeatIds?.some((id) => !owns(id))) return 'Requires ' + names(p.allOfFeatIds.filter((id) => !owns(id)))
  if (p.anyOfFeatIds?.length && !p.anyOfFeatIds.some(owns)) return 'Requires one of ' + names(p.anyOfFeatIds)
  if (p.excludedFeatIds?.some(owns)) return 'Excluded by ' + names(p.excludedFeatIds.filter(owns))
}

function speciesRequirement(p: Requirements, species: number | undefined, data: Catalog) {
  const raceNames = (ids: number[]) =>
    ids
      .map((id) => [...data.races.values()].find((r) => r.speciesId === id)?.name ?? 'a race specified by this feature')
      .join(' or ')
  if (p.requiredSpeciesIds?.length && !p.requiredSpeciesIds.includes(species ?? -1))
    return 'Requires ' + raceNames(p.requiredSpeciesIds)
  if (p.excludedSpeciesIds?.includes(species ?? -1)) return 'Excludes ' + raceNames(p.excludedSpeciesIds)
}

function statRequirement(p: Requirements, s: Sheet) {
  if (p.minimumAbilityScore && (s.stats[p.minimumAbilityScore.ability] ?? 0) < p.minimumAbilityScore.score)
    return 'Requires ' + p.minimumAbilityScore.ability + ' ' + String(p.minimumAbilityScore.score)
  if (p.baseAttackBonus && s.bab < p.baseAttackBonus) return 'Requires base attack bonus ' + String(p.baseAttackBonus)
  if (p.performRanks && (s.skills.get(1879048609) ?? 0) < p.performRanks)
    return 'Requires ' + String(p.performRanks) + ' Perform ranks'
}

function unpublishedRequirement(p: Requirements) {
  const unknown = Object.keys(p).filter(
    (k) =>
      !(k === 'rules' && p.rules?.every(excludedAlignment)) &&
      !(
        k === 'traitRequirements' &&
        p.traitRequirements?.every((t) =>
          p.rules?.some((r) => excludedAlignment(r) && r.testedPropertyId === t.propertyId && r.value === t.value)
        )
      ) &&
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
  if (unknown.length) return 'The published data contains an unverified prerequisite'
}

function source(s: Sheet, f: Feature, data: Catalog, origin?: TreeSpellSource) {
  const previous = s.sources.get(f.id)
  if (previous && (f.id === 1879268364 || f.id === 1879064182)) return
  s.sources.set(f.id, {
    feature: f,
    count: (previous?.count ?? 0) + 1,
    treeName: origin?.choice.id === f.id ? origin.tree.name : previous?.treeName,
    treeRank: origin?.choice.id === f.id ? origin.rank : previous?.treeRank
  })
  for (const ref of f.grantedSpells ?? []) {
    const { castingId, spellId } = 'actionId' in ref ? { castingId: ref.id, spellId: ref.actionId } : ref
    const grants = s.granted.get(castingId) ?? []
    if (
      !grants.some(
        (existing) =>
          existing.spellId === spellId &&
          existing.origin?.tree.id === origin?.tree.id &&
          existing.origin?.choice.id === origin?.choice.id
      )
    ) {
      grants.push({ spellId, origin })
      s.granted.set(castingId, grants)
    }
  }
  for (const effect of f.effects ?? [])
    if (effect.activation === 'OnAcquire' && effect.grantedFeatId) grant(s, effect.grantedFeatId, data, false, origin)
}
function grant(s: Sheet, id: number, data: Catalog, progression = false, origin?: TreeSpellSource) {
  // Progression rows can award another Pact Die or Lore rank; nested grants establish ownership.
  const f = data.feats.get(id)
  const count = s.feats.get(id) ?? 0
  if (
    ((!progression || id === heroicDurabilityId) && count > 0) ||
    (f?.maxAcquisitions !== undefined && count >= f.maxAcquisitions)
  )
    return
  const levels = s.automatic.get(id) ?? []
  levels.push(Math.max(1, s.level))
  s.automatic.set(id, levels)
  s.feats.set(id, count + 1)
  if (f) source(s, f, data, origin)
  else s.coverage.add('Missing granted feat ' + String(id))
}
export function skillTraining(s: Sheet, skill: Skill, data: Catalog) {
  if (s.level > 20 || s.trainingClass === null) return undefined
  const requiredClasses = skill.requiresAnyOwnedOrTrainingClassId
  if (
    requiredClasses &&
    ![...s.classes.keys()].some(
      (id) =>
        requiredClasses.includes(id) ||
        (skill.classSkillFor.includes(id) && requiredClasses.includes(data.classes.get(id)?.baseClassId ?? -1))
    )
  )
    return undefined
  const classSkill = (id: number) => data.classes.get(id)?.classSkills?.some((v) => v.id === skill.id)
  const rules = data.skillRules
  const ranks = s.skills.get(skill.id) ?? 0
  return {
    ranks,
    pointsSpent: s.skillPointsSpent.get(skill.id) ?? 0,
    usable: skill.canUseUntrained || ranks > 0,
    gain: classSkill(s.trainingClass) ? rules.classSkillRanksPerPoint : rules.crossClassSkillRanksPerPoint,
    cap:
      (trainedCharacterLevel(s) + rules.classSkillCapLevelOffset) *
      ([...s.classes.keys()].some(classSkill) ? 1 : rules.crossClassSkillCapMultiplier)
  }
}
// The package groups these elective feats by class/race without a general-slot marker.
const additionalGeneralFeats = new Set([1879180277, 1879180287, 1879180273, 1879056423, 1879056424])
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
  return (
    additionalGeneralFeats.has(f.id) ||
    !['feat/advancement/', 'feat/class/', 'feat/race/', 'feat/past-life/'].some((prefix) => f.file.startsWith(prefix))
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

// Use the same qualifiers in Training and share text, even when only one variant is currently eligible.
export function featChoiceDetails(data: Catalog) {
  const labels = new Map<number, string>()
  const byName = Map.groupBy(
    [...data.feats.values()].filter((f) => !f.hidden),
    (f) => f.name
  )
  for (const siblings of byName.values()) {
    if (siblings.length < 2) continue
    const byRequirement = Map.groupBy(siblings, (f) => featVariant(f, data))
    for (const [requirement, group] of byRequirement) {
      const byEffect = Map.groupBy(group, (f) => (group.length > 1 ? shortFeatEffect(f.description) : ''))
      for (const [effect, matches] of byEffect) {
        matches
          .toSorted((a, b) => a.id - b.id)
          .forEach((feat, i) => {
            const option = matches.length > 1 ? 'Option ' + String(i + 1) : ''
            labels.set(feat.id, [requirement, effect, option].filter(Boolean).join(' · '))
          })
      }
    }
  }
  return labels
}

function shortFeatEffect(description = '') {
  const dice = /\b\d+d\d+(?: \w+ damage)?\b/i.exec(description)
  if (dice) return dice[0]
  const first = description.split(/[.!?\n]/, 1)[0].trim()
  return first.length <= 64 ? first : ''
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
  const feats = b.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'feat' ? [data.feats.get(d.id)] : [])))
  return alignments.filter(
    (a) =>
      classes.every((cls) => !alignmentProblem(cls, a, data)) &&
      feats.every((f) => !featAlignmentProblem(f?.prerequisites, a))
  )
}
function classProblem(cls: Class, alignment: string, s: Sheet, data: Catalog) {
  const reason = alignmentProblem(cls, alignment, data)
  if (reason) return reason
  if (s.classes.has(cls.id)) return
  const sameBase = [...s.classes.keys()].find(
    (id) => (data.classes.get(id)?.baseClassId ?? id) === (cls.baseClassId ?? cls.id)
  )
  if (sameBase !== undefined)
    return cls.name + ' shares a class family with ' + (data.classes.get(sameBase)?.name ?? 'another trained class')
  if (s.classes.size >= 3) return cls.name + ' would be a fourth heroic class'
  const grants = cls.classLevels?.find((row) => row.level === 1)?.grantedFeats ?? []
  for (const id of s.feats.keys()) {
    const owned = data.feats.get(id)
    const conflict = grants.find(
      (f) =>
        owned?.prerequisites?.excludedFeatIds?.includes(f.id) === true ||
        data.feats.get(f.id)?.prerequisites?.excludedFeatIds?.includes(id)
    )
    if (conflict) return cls.name + ' grants ' + conflict.name + ', which conflicts with ' + (owned?.name ?? 'an owned feat')
  }
}
function tierFiveCategory(tree: Index) {
  if (tree.kind === 'reaper') return undefined
  return tree.kind === 'epic-destiny' ? ('destiny' as const) : ('heroic' as const)
}

function rankRestrictions(
  tree: Tree,
  node: TreeNode,
  s: Sheet,
  tierFivePool: ReturnType<typeof tierFiveCategory>,
  capstone: boolean
) {
  if (capstone && s.capstone && s.capstone.id !== tree.id) return 'Refund the capstone in ' + s.capstone.name + ' first'
  const owner = tierFivePool && s.tierFive[tierFivePool]
  if (node.tier === 5 && owner && owner.id !== tree.id)
    return (
      'Remove all Tier 5 ranks from ' +
      owner.name +
      ' to train Tier 5 in another ' +
      (tierFivePool === 'heroic' ? 'enhancement tree' : 'destiny')
    )
  if ((s.spent.get(tree.id) ?? 0) < (node.pointsSpentInTree ?? 0))
    return 'Requires ' + String(node.pointsSpentInTree) + ' points already spent in ' + tree.name
}

function rankLinks(tree: Tree, node: TreeNode, rank: number, s: Sheet) {
  let unverifiedLink: string | undefined
  for (const link of linkedRequirements(tree, node, rank)) {
    const purchased = s.ranks.get(String(tree.id) + '/' + String(link.location))?.rank ?? 0
    if (link.unverifiedRank && purchased < rank)
      unverifiedLink =
        node.name + ' rank ' + String(rank) + ': required upstream rank in ' + link.name + ' is unpublished'
    if (purchased < link.rank)
      return {
        problem: node.name + ' rank ' + String(rank) + ' requires ' + link.name + ' rank ' + String(link.rank) + '.'
      }
  }
  return { unverifiedLink }
}

function purchaseCost(tree: Tree, choice: Feature, pool: Pool, s: Sheet) {
  const epic = tree.kind === 'epic-destiny'
  if (epic && !s.slotted.has(tree.id)) return 'Slot this destiny first'
  if (
    (tree.kind === 'reaper') !== (pool === 'Reaper Points') ||
    epic !== (pool === 'Destiny Points') ||
    (pool === 'Racial AP' && tree.kind !== 'race') ||
    (pool === 'Universal AP' && tree.kind !== 'universal')
  )
    return 'Point pool is incompatible with this tree'
  const cost = rankCost(tree, choice)
  if (cost === undefined) return 'Unpublished purchase cost'
  if (s.pools[pool] < cost)
    return (
      'Costs ' +
      String(cost) +
      ' ' +
      pool +
      '. ' +
      String(s.pools[pool]) +
      ' available at level ' +
      String(s.level) +
      '.'
    )
  return cost
}

export function rankPurchase(d: Extract<Decision, { kind: 'rank' }>, s: Sheet, b: Build, data: Catalog) {
  const race = data.races.get(data.classes.get(b.iconicId ?? -1)?.raceId ?? b.raceId ?? -1)
  const tree = data.trees.get(d.tree)
  if (!tree) return 'Tree record unavailable'
  const err = treeProblem(tree, s, b, race?.id, data)
  if (err) return err
  if (tree.kind === 'class' && !s.classTrees.includes(tree.id))
    return 'Select ' + tree.name + ' in one of the three class tree slots'
  const node = tree.nodes.find((n) => n.location === d.location)
  const key = String(d.tree) + '/' + String(d.location)
  const rank = (s.ranks.get(key)?.rank ?? 0) + 1
  const choice = node?.ranks.find((v) => v.rank === d.rank)?.choices.find((c) => c.id === d.choice)
  if (!node || !choice) return 'Rank or choice unavailable in ' + (node?.name ?? 'this cell')
  const tierFivePool = tierFiveCategory(tree)
  const capstone = tierFivePool === 'heroic' && node.tier === 0 && node.pointsSpentInTree === 40
  const restriction = rankRestrictions(tree, node, s, tierFivePool, capstone)
  if (restriction) return restriction
  const { problem, unverifiedLink } = rankLinks(tree, node, d.rank, s)
  if (problem) return problem
  if (rank !== d.rank) return 'Requires the previous rank in ' + node.name
  const req = prerequisite(
    choice.prerequisites,
    s,
    race?.speciesId,
    data,
    tree.kind === 'class' ? tree.classIds : undefined
  )
  if (req) return req

  const cost = purchaseCost(tree, choice, d.pool, s)
  if (typeof cost === 'string') return cost
  if (choice.maxAcquisitions !== undefined && (s.sources.get(choice.id)?.count ?? 0) >= choice.maxAcquisitions)
    return 'Maximum acquisitions reached'
  return {
    tree,
    node,
    key,
    choice,
    cost,
    capstone,
    unverifiedLink,
    tierFivePool: node.tier === 5 ? tierFivePool : undefined
  }
}
export function destinyUnlockCount(b: Build, data: Catalog) {
  const roster = [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny')
  const confirmed = roster.filter((t) => b.unlocks.includes(t.id)).length
  return Math.min(roster.length, Math.max(confirmed, b.unlockedDestinyCount ?? 0))
}

// Older saves used the same list for Fate unlocks and displayed trees. Keep trained trees visible first.
export function plannedDestinies(b: Build, data: Catalog, slotted: Set<number>) {
  if (b.destinySlots)
    return b.destinySlots
      .filter((id): id is number => id !== null && data.treeIndex.get(id)?.kind === 'epic-destiny')
      .slice(0, data.destinyRules.maxSlottedTrees)
  const unlocked = b.unlocks.filter((id) => data.treeIndex.get(id)?.kind === 'epic-destiny')
  return [...new Set([...unlocked.filter((id) => slotted.has(id)), ...unlocked])].slice(
    0,
    data.destinyRules.maxSlottedTrees
  )
}
function initializeSheet(b: Build, data: Catalog, pointBuy: PointBuy, race: Race | undefined) {
  // Saves predating tree selection retain their first three purchased universal trees.
  const selected =
    b.universalTrees ?? b.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : [])))
  const universals = [
    ...new Set(selected.filter((id): id is number => id !== null && data.treeIndex.get(id)?.kind === 'universal'))
  ].slice(0, maxUniversalTrees)
  const s = initial(b, pointBuy, new Set(universals))
  // Older builds have purchases but no slot selections. Preserve the first three trained trees.
  const savedClassTrees =
    b.classTrees ?? b.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : [])))
  s.classTrees = [...new Set(savedClassTrees.filter((id) => data.treeIndex.get(id)?.kind === 'class'))].slice(
    0,
    maxClassTrees
  )
  for (const f of race?.grantedFeats ?? []) grant(s, f.id, data)
  return s
}

function applyAbilityTomes(s: Sheet, ownedTomes: Record<string, number>) {
  for (const ability of abilities) {
    const bonus = effectiveTome(ownedTomes[ability], trainedCharacterLevel(s))
    s.stats[ability] += bonus - (s.tomes.get(ability) ?? 0)
    s.tomes.set(ability, bonus)
  }
}

function applyPastLives(s: Sheet, b: Build, data: Catalog, lives: ReturnType<typeof pastLifeProgress>) {
  s.pools['Racial AP'] += lives.racial
  const passiveLives = b.pastLives.filter((id) => !completionistIds.has(id) && !lives.racialIds.has(id))
  for (const id of [...passiveLives, ...lives.racialFeats]) {
    const f = data.feats.get(id)
    if (!f || !lives.selectableIds.has(id)) {
      s.issues.push({ level: 1, index: -1, reason: 'Remove the unavailable saved selection in Past Lives.' })
      continue
    }
    if ((s.feats.get(id) ?? 0) >= (f.maxAcquisitions ?? 1)) {
      s.issues.push({ level: 1, index: -1, reason: 'Reduce the number of ' + f.name + ' acquisitions in Past Lives.' })
      continue
    }
    s.feats.set(id, (s.feats.get(id) ?? 0) + 1)
    source(s, f, data)
  }
}

function grantLevelBenefits(s: Sheet, data: Catalog, lives: ReturnType<typeof pastLifeProgress>) {
  const level = trainedCharacterLevel(s)
  if (level === 1 && lives.rows.Racial.length > 0 && lives.racial === lives.rows.Racial.length)
    grant(s, racialCompletionist, data)
  if (level === 3 && lives.heroicTotal > 0 && lives.heroicFamilies === lives.heroicTotal)
    grant(s, heroicCompletionist, data)
  if (level === data.destinyRules.fateBonusesMinimumCharacterLevel) {
    const r = data.destinyRules
    const epicCompletionistCount = Math.floor(lives.epic / r.epicPastLivesPerCompletionistPoint)
    for (let copy = 0; copy < epicCompletionistCount; copy++) grant(s, epicCompletionist, data, true)
  }
}

function validateCreation(
  s: Sheet,
  b: Build,
  data: Catalog,
  l: Level,
  race: Race | undefined,
  iconic: Class | undefined,
  lastPlanned: number
) {
  const fail = (reason: string) => s.issues.push({ level: s.level, index: -1, reason })
  if (!race && lastPlanned > 0) fail('Select a race')
  if (b.iconicId !== null && iconic?.kind !== 'iconic') fail('Select a published iconic origin')
  if (
    iconic?.kind === 'iconic' &&
    ((l.classId !== null && l.classId !== iconic.startingClassId) || (b.raceId !== null && b.raceId !== iconic.raceId))
  )
    fail(
      iconic.name +
        ' starts as ' +
        (data.classes.get(iconic.startingClassId ?? -1)?.name ?? 'its linked class') +
        ' with the ' +
        (race?.name ?? 'linked') +
        ' race. Review the origin in Creation.'
    )
  if (race?.iconicClassId && race.iconicClassId !== iconic?.id) fail(race.name + ' requires its iconic origin')
  if (!alignments.includes(b.alignment)) fail('Select a playable alignment')
  if (s.pointBuy.error) fail(s.pointBuy.error)
}

function addStartingClassTrees(s: Sheet, cls: Class, data: Catalog) {
  for (const tree of data.treeIndex.values()) {
    if (tree.kind === 'class' && tree.classIds?.includes(cls.id) && !s.classTrees.includes(tree.id))
      s.classTrees.push(tree.id)
    if (s.classTrees.length === maxClassTrees) break
  }
}

function trainHeroicClass(
  s: Sheet,
  b: Build,
  data: Catalog,
  cls: Class | undefined,
  row: ClassLevel | undefined,
  classLevel: number,
  lastPlanned: number
) {
  if (s.level > 20) return false
  if (!cls || !row) {
    if (s.level <= lastPlanned)
      s.issues.push({ level: s.level, index: -1, reason: 'Select a class with a published progression row' })
    return false
  }
  const problem = classProblem(cls, b.alignment, s, data)
  if (problem) {
    s.issues.push({ level: s.level, index: -1, reason: problem })
    return false
  }
  s.classHP.heroic += cls.hitDie ?? 0
  s.classes.set(cls.id, classLevel)
  s.trainedClassByLevel.set(s.level, cls.id)
  if (classLevel === 1 && s.classTrees.length < maxClassTrees) addStartingClassTrees(s, cls, data)
  for (const f of row.grantedFeats ?? []) grant(s, f.id, data, true)
  return true
}

function grantEpicLevel(s: Sheet, data: Catalog) {
  s.classHP.postHeroic += 10
  const epic = s.level <= 30
  grant(s, epic ? 1879206904 : 1879281084, data, true) // Epic or Legendary Power.
  if (epic) grant(s, 1879162415, data, true) // Epic Skills.
  if (s.level % 2 === 0) grant(s, epic ? 1879274152 : 1879281083, data, true) // Epic or Legendary Knowledge.
}

function setSkillBudget(
  s: Sheet,
  l: Level,
  cls: Class | undefined,
  race: Race | undefined,
  trained: boolean,
  ownedTomes: Record<string, number>
) {
  const abilityIncrease =
    trainedCharacterLevel(s) === s.level && s.level % 4 === 0
      ? l.decisions.find((decision) => decision.kind === 'ability')
      : undefined
  const intelligenceIncrease = abilityIncrease?.ability === 'Intelligence' ? 1 : 0
  // A skill purchase uses that level's permanent Intelligence even if it was entered before the increase.
  const intelligenceTome = l.decisions.reduce(
    (bonus, decision) =>
      decision.kind === 'tome' && decision.ability === 'Intelligence' && decision.bonus <= maxAbilityTome
        ? Math.max(bonus, decision.bonus)
        : bonus,
    ownedTomes.Intelligence
  )
  const tomeIncrease =
    s.level === 1 ? 0 : effectiveTome(intelligenceTome, trainedCharacterLevel(s)) - (s.tomes.get('Intelligence') ?? 0)
  const intelligence = s.stats.Intelligence + intelligenceIncrease + tomeIncrease
  const skillBase = cls?.baseSkillPointsPerLevel

  if (trained && skillBase !== undefined) {
    const perLevel = Math.max(
      1,
      skillBase + (race?.bonusSkillPointsPerLevel ?? 0) + Math.floor((intelligence - 10) / 2)
    )
    s.skillPointBudget = perLevel * (s.level === 1 ? 4 : 1)
  } else s.skillPointBudget = 0
  s.skillPointsRemaining = s.skillPointBudget
  s.trainingClass = trained && cls ? cls.id : null
}

function updateClassTotals(s: Sheet, data: Catalog, destinyTomes: number) {
  s.bab = 0
  for (const k of ['fortitude', 'reflex', 'will'] as const) s.baseSaves[k] = 0
  for (const [id, n] of s.classes) {
    const cur = data.classes.get(id)?.classLevels?.find((v) => v.level === n)
    if (cur) {
      s.bab += cur.baseAttackBonus
      for (const k of ['fortitude', 'reflex', 'will'] as const) s.baseSaves[k] += cur[k]
    }
  }
  const dp = destinyPoints(s.fate, s.feats.get(epicCompletionist) ?? 0, destinyTomes, trainedCharacterLevel(s), data)
  s.permanent = dp.permanent
  s.destinyPointBudget = dp.total
  s.pools['Destiny Points'] =
    dp.total - [...s.spent].reduce((v, [id, n]) => v + (data.treeIndex.get(id)?.kind === 'epic-destiny' ? n : 0), 0)
}

interface LevelContext {
  s: Sheet
  b: Build
  data: Catalog
  race?: Race
  iconic?: Class
  cls?: Class
  row?: ClassLevel
  book?: Book
  classLevel: number
  trained: boolean
  completedHeroic: boolean
}
type Pending = (reason: string) => string | undefined
const poolFor = (slot: Slot) => (slot === 'Epic' ? 'General' : slot)
function grantAutomaticRoster(roster: number[], { s, data, race, cls }: LevelContext) {
  for (const id of roster) {
    const f = data.feats.get(id)
    if (f && !prerequisite(f.prerequisites, s, race?.speciesId, data, cls ? [cls.id] : undefined))
      grant(s, id, data, true)
  }
}

// The chosen pact or domain determines later awards in these rows.
function hasAutomaticRoster(cls: Class | undefined, classLevel: number) {
  if (cls?.id === 1879098842) return classLevel > 1
  return (cls?.id === 1879048301 || cls?.baseClassId === 1879048301) && [5, 9, 14].includes(classLevel)
}

function classFeatOptions(ctx: LevelContext) {
  const roster = ctx.trained ? (ctx.row?.featOptions?.map((f) => f.id) ?? []) : []
  if (!hasAutomaticRoster(ctx.cls, ctx.classLevel)) return roster
  grantAutomaticRoster(roster, ctx)
  return []
}

function featAwards(ctx: LevelContext) {
  const { s, cls, classLevel, race, iconic, trained, row } = ctx
  // Common level awards follow the DDO manual and U29/U69 progression; see the package gap report.
  const remaining: Partial<Record<Slot | 'Ability increases', number>> = {
    General: Number(trainedCharacterLevel(s) === s.level && (s.level === 1 || s.level % 3 === 0)),
    Destiny: Number([22, 25, 28, 31, 34].includes(s.level)),
    Legendary: Number(s.level === 30),
    'Creation bonus': s.level === 1 ? (race?.bonusFeatsAtCreation ?? 0) : 0,
    'Ability increases': Number(trainedCharacterLevel(s) === s.level && s.level % 4 === 0)
  }
  if (trained && (row?.awardsBonusFeat || row?.awardsCombatFeat || (cls?.id === 1879098842 && classLevel === 1)))
    remaining.Class = 1
  const classOptions = classFeatOptions(ctx)
  const racialOptions = s.level === 1 ? (race?.racialFeatOptions?.map((f) => f.id) ?? []) : []
  // Update 74 gives Dark Bargainers one Dark Gift at character creation, in addition to their Warlock pact.
  if (s.level === 1 && iconic?.id === 1879297150 && race?.iconicClassId === iconic.id) remaining['Racial choice'] = 1
  s.provisionalSlots.clear()
  if (remaining.Class === undefined && classOptions.length) s.provisionalSlots.add('Class')
  if (remaining['Racial choice'] === undefined && racialOptions.length) s.provisionalSlots.add('Racial choice')
  return { remaining, classOptions, racialOptions }
}

type FeatAwards = ReturnType<typeof featAwards>
function featProblem(f: Feature & { file: string }, slot: Slot, ctx: LevelContext, awards: FeatAwards) {
  const { s, cls, completedHeroic, data, race, row, trained } = ctx
  const { classOptions, racialOptions, remaining } = awards
  if (s.level > 20 && !completedHeroic) return 'Complete 20 heroic class levels first'
  if (!race || !s.classes.size || (s.level <= 20 && !trained)) return 'Choose a race and train a class first'
  if (
    (slot === 'Epic' && s.level < 21) ||
    !featEligible(f, slot, classOptions, racialOptions, trained && row?.awardsCombatFeat)
  )
    return 'Unavailable for this feat slot'
  if (s.automatic.get(f.id)?.includes(s.level)) return 'Automatically granted at this level'

  const owned = featOwnershipProblem(f, s, data)
  if (owned) return owned
  const req = prerequisite(
    f.prerequisites,
    s,
    race.speciesId,
    data,
    slot === 'Class' && cls && classOptions.includes(f.id) ? [cls.id] : undefined
  )
  if (req) return req
  if (remaining[poolFor(slot)] === 0) {
    return s.provisionalSlots.has(slot)
      ? 'The game data does not confirm a second choice for this feat slot.'
      : 'No remaining ' + slot.toLowerCase() + ' slots'
  }
}

function featOwnershipProblem(f: Feature, s: Sheet, data: Catalog) {
  const proficiency = ownedWeaponProficiency(f, s, data)
  if (proficiency) return 'Already covered by ' + proficiency.name
  if (f.maxAcquisitions !== undefined && (s.feats.get(f.id) ?? 0) >= f.maxAcquisitions)
    return 'Maximum acquisitions reached'
}

function spendAward(key: Slot | 'Ability increases', remaining: FeatAwards['remaining'], pending: Pending) {
  const pool = key === 'Ability increases' ? key : poolFor(key)
  const count = remaining[pool]
  if (count === undefined) {
    const reason = pending('The game data lists this choice but does not say how many you can take at this level.')
    if (!reason) remaining[pool] = 0
    return reason
  }
  if (count <= 0) return 'No remaining ' + key.toLowerCase() + ' slots'
  remaining[pool] = count - 1
}

function trainSkill(d: Extract<Decision, { kind: 'skill' }>, ctx: LevelContext) {
  const { s, data, trained, cls } = ctx
  if (s.level > 20) return 'Skill training ends at level 20'
  const skill = data.skills.get(d.id)
  if (!trained || !cls || !skill) return 'Requires a trained class and catalog skill'
  const training = skillTraining(s, skill, data)
  if (!training)
    return (
      'Requires ' +
      (skill.requiresAnyOwnedOrTrainingClassId ?? []).map((id) => data.classes.get(id)?.name ?? 'a qualifying class').join(' or ')
    )
  const ranks = training.ranks + d.points * training.gain
  if (ranks > training.cap) return 'Exceeds rank cap ' + String(training.cap)
  if (cls.baseSkillPointsPerLevel === undefined) return 'The class skill-point award is unavailable'
  if (d.points > s.skillPointsRemaining)
    return 'Skill points available at level ' + String(s.level) + ': ' + String(s.skillPointsRemaining) + '.'
  s.skillPointsRemaining -= d.points
  s.skills.set(d.id, ranks)
  s.skillPointsSpent.set(d.id, training.pointsSpent + d.points)
}

export function remainingSpellChoices(s: Sheet, book: Book | undefined, row: number, tier: number) {
  const known = book?.knownSpellsByClassLevel?.[row]?.[tier]
  if (known === undefined) return undefined
  const previous = Math.max(0, book?.knownSpellsByClassLevel?.[row - 1]?.[tier] ?? 0)
  const spent = s.learned.slice(s.learnedAtLevelStart).filter(spell => spell.spellLevel === tier).length
  return Math.max(0, known - previous - spent)
}

function learnSpell(d: Extract<Decision, { kind: 'spell' }>, ctx: LevelContext, pending: Pending) {
  const { s, data, trained, cls, book, classLevel } = ctx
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
  if (s.learned.some((v) => v.classId === cls.id && v.castingId === d.castingId)) return 'Casting already learned'
  const remaining = remainingSpellChoices(s, book, classLevel - 1, tier)
  if (remaining === undefined) {
    const err = pending('Missing published learned spells award for this level')
    if (err) return err
  } else if (!remaining) return 'No more choices for this spell level at ' + cls.name + ' ' + String(classLevel)
  s.learned.push({ spellId: d.spellId, castingId: d.castingId, classId: cls.id, spellLevel: tier })
}

function slotDestiny(tree: number, { s, b, data }: LevelContext) {
  const r = data.destinyRules
  const reason = destinyLevelProblem(s, data)
  if (reason) return reason
  if (
    data.treeIndex.get(tree)?.kind !== 'epic-destiny' ||
    !b.unlocks.includes(tree) ||
    (b.destinySlots && !b.destinySlots.includes(tree))
  )
    return 'Confirm access to this destiny in Epic Destinies'
  if (s.slotted.has(tree)) return 'Destiny already slotted'
  if (s.slotted.size >= r.maxSlottedTrees) return 'Maximum ' + String(r.maxSlottedTrees) + ' slotted destinies'
  s.slotted.add(tree)
}

function trainRank(d: Extract<Decision, { kind: 'rank' }>, { s, b, data }: LevelContext, pending: Pending) {
  const purchase = rankPurchase(d, s, b, data)
  if (typeof purchase === 'string') return purchase
  const { tree, key, choice, cost } = purchase
  if (purchase.unverifiedLink) {
    const unresolved = pending(purchase.unverifiedLink)
    if (unresolved) return unresolved
  }
  s.pools[d.pool] -= cost
  if (d.pool === 'Ordinary AP') s.ordinarySpent += cost
  s.spent.set(tree.id, (s.spent.get(tree.id) ?? 0) + cost)
  if (purchase.capstone) s.capstone = tree
  if (purchase.tierFivePool) s.tierFive[purchase.tierFivePool] = tree
  s.ranks.set(key, d)
  s.ownedChoices.add(choice.id)
  const origin = { tree, choice, rank: purchase.node.ranks.length > 1 ? d.rank : undefined }
  source(s, choice, data, origin)
  // Some published purchases explicitly grant SLAs in their text without a casting reference.
  const description = choice.description?.match(
    /^(?:You have committed the spell [^.]+ as a spell-like ability|Taking this Enhancement grants you [^.]+ SLAs?[^.]*?)\./i
  )?.[0]
  if (description && !choice.grantedSpells?.length) {
    s.descriptionSLAs.set(choice.id, { ...origin, description })
  }
}

function toggleStance(d: Extract<Decision, { kind: 'toggle' }>, s: Sheet, data: Catalog) {
  const f = s.sources.get(d.id)?.feature
  if (!f || !isSheetToggle(f)) return 'Requires the purchased stance or mantle'
  if (
    d.active &&
    f.abilityType === 'destinyMantle' &&
    !s.active.has(d.id) &&
    [...s.active].filter((id) => s.sources.get(id)?.feature.abilityType === 'destinyMantle').length >=
      data.destinyRules.maxActiveMantles
  )
    return 'Deactivate the current mantle first'
  if (d.active) {
    for (const id of s.active) {
      const previous = s.sources.get(id)?.feature
      if (previous && stancesConflict(previous, f)) s.active.delete(id)
    }
    s.active.add(d.id)
  } else s.active.delete(d.id)
}

function trainAbilityTome(d: Extract<Decision, { kind: 'tome' }>, s: Sheet, ownedTomes: Record<string, number>) {
  if (d.bonus > maxAbilityTome) return 'Ability tomes are capped at +8'
  if (d.bonus < ownedTomes[d.ability]) return 'Tome bonus is below the existing inherent bonus'
  ownedTomes[d.ability] = d.bonus
  if (s.level > 1) applyAbilityTomes(s, ownedTomes)
}

function applyDecision(
  d: Decision,
  ctx: LevelContext,
  awards: FeatAwards,
  pending: Pending,
  ownedTomes: Record<string, number>
): string | undefined {
  const { s, data } = ctx
  switch (d.kind) {
    case 'tome':
      return trainAbilityTome(d, s, ownedTomes)
    case 'ability': {
      if (trainedCharacterLevel(s) !== s.level)
        return s.level > 20 ? 'Complete 20 heroic class levels first' : 'Train the missing class levels first'
      const err = spendAward('Ability increases', awards.remaining, pending)
      if (err) return err
      s.stats[d.ability]++
      return
    }
    case 'skill':
      return trainSkill(d, ctx)
    case 'feat': {
      const f = data.feats.get(d.id)
      if (!f) return 'Choose a replacement feat at this level. The saved feat is missing from the catalog.'
      const err = featProblem(f, d.slot, ctx, awards) ?? spendAward(d.slot, awards.remaining, pending)
      if (err) return err
      s.feats.set(f.id, (s.feats.get(f.id) ?? 0) + 1)
      source(s, f, data)
      return
    }
    case 'spell':
      return learnSpell(d, ctx, pending)
    case 'rank':
      return trainRank(d, ctx, pending)
    case 'slotTree':
      return slotDestiny(d.tree, ctx)
    case 'toggle':
      return toggleStance(d, s, data)
  }
}

function replayDecisions(
  level: Level,
  ctx: LevelContext,
  awards: FeatAwards,
  ownedTomes: Record<string, number>,
  verifiedOnly: boolean
) {
  const { s } = ctx
  level.decisions.forEach((d, index) => {
    const pending: Pending = (reason) => {
      s.pending.push({ level: s.level, index, reason })
      return verifiedOnly ? reason : undefined
    }
    const reason = applyDecision(d, ctx, awards, pending, ownedTomes)
    if (reason) s.issues.push({ level: s.level, index, reason })
  })
}

function availableFeatSlots(
  ctx: LevelContext,
  awards: FeatAwards,
  featCatalog: (Feature & { file: string })[],
  showTraining: boolean
) {
  const { s, data, trained, completedHeroic } = ctx
  const { remaining } = awards
  const unfilledFeats: Slot[] = []
  if (!trained && !completedHeroic) return unfilledFeats
  for (const slot of featSlots) {
    if (remaining[poolFor(slot)] === 0 || (slot === 'Epic' && s.level < 21)) continue
    if (
      (slot === 'Class' || slot === 'Racial choice') &&
      remaining[slot] === undefined &&
      !s.provisionalSlots.has(slot)
    )
      continue
    const eligible = featCatalog.filter((feat) => !featProblem(feat, slot, ctx, awards))
    const options = distinctFeatOptions(eligible, data)
    if (!options.length) continue
    if (showTraining) s.featOptions.set(slot, options)
    unfilledFeats.push(slot)
  }
  return unfilledFeats
}

function missingFeatLabel(slots: Slot[]) {
  const labels = slots
    .filter((slot) => slot !== 'Epic' || !slots.includes('General'))
    .map((slot) => {
      if (slot === 'Legendary') return 'Scion'
      if (slot === 'General' && slots.includes('Epic')) return 'General or Epic'
      return slot
    })
  return 'Choose feats (' + labels.join(', ') + ')'
}

function canLearnMoreSpells({ trained, book, s, cls, data, classLevel }: LevelContext) {
  if (!trained || !book?.knownSpellsByClassLevel) return false
  const known = book.knownSpellsByClassLevel[classLevel - 1] ?? []
  return known.some(
    (_, tier) =>
      (remainingSpellChoices(s, book, classLevel - 1, tier) ?? 0) > 0 &&
      (book.slotsByClassLevel?.[classLevel - 1]?.[tier] ?? -1) >= 0 &&
      book.spellsByLevel[tier]?.some(
        (ref) =>
          !s.granted.has(ref.castingId) &&
          !s.learned.some((spell) => spell.classId === cls?.id && spell.castingId === ref.castingId) &&
          resolveCasting(data, ref)
      )
  )
}

function recordIncompleteLevel(ctx: LevelContext, awards: FeatAwards, unfilledFeats: Slot[]) {
  const { s, cls, race, data, trained, completedHeroic } = ctx
  const { remaining } = awards
  const missing: string[] = []
  if (s.level === 1 && !race) missing.push('Choose a race')
  if (s.level === 1 && s.pointBuy.remaining !== null && s.pointBuy.remaining > 0)
    missing.push('Allocate starting ability points')
  if (s.level <= 20 && !cls) missing.push('Choose a class')
  if ((trained || completedHeroic) && remaining['Ability increases'] === 1) missing.push('Choose an ability increase')
  if (unfilledFeats.length) missing.push(missingFeatLabel(unfilledFeats))
  if (
    s.skillPointsRemaining > 0 &&
    [...data.skills.values()].some((skill) => {
      const training = skillTraining(s, skill, data)
      return training && training.ranks + training.gain <= training.cap
    })
  )
    missing.push('Spend remaining skill points')
  if (canLearnMoreSpells(ctx)) missing.push('Choose spells')
  if (missing.length) s.incompleteLevels.set(s.level, missing)
}

function prepareLevel(
  { s, b, data, race, iconic, destinyTomes }: Pick<LevelContext, 's' | 'b' | 'data' | 'race' | 'iconic'> & {
    destinyTomes: number
  },
  l: Level,
  lastPlanned: number,
  showTraining: boolean,
  ownedTomes: Record<string, number>,
  lives: ReturnType<typeof pastLifeProgress>
): LevelContext {
  if (s.level === 1) validateCreation(s, b, data, l, race, iconic, lastPlanned)
  if (s.level > 20 && l.classId !== null)
    s.issues.push({ level: s.level, index: -1, reason: 'Heroic class training ends at level 20' })
  const cls = data.classes.get((s.level === 1 ? iconic?.startingClassId : undefined) ?? l.classId ?? -1)
  const classLevel = (s.classes.get(cls?.id ?? -1) ?? 0) + 1
  const row = cls?.classLevels?.find((v) => v.level === classLevel)
  const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
  if (showTraining && s.level <= 20) {
    s.classOptions = [...data.classes.values()].filter(
      (c) => (c.kind === 'standard' || c.kind === 'archetype') && !classProblem(c, b.alignment, s, data)
    )
  }
  const trained = trainHeroicClass(s, b, data, cls, row, classLevel, lastPlanned)
  if (trained && s.trainedClassByLevel.size === reaperUnlockLevel) s.pools['Reaper Points'] = b.reaperPoints
  const completedHeroic = s.level > 20 && s.trainedClassByLevel.size === 20
  if (trained || completedHeroic) grantLevelBenefits(s, data, lives)
  if (completedHeroic) grantEpicLevel(s, data)
  // The planner allocates the full AP award earned during each trained heroic level.
  s.pools['Ordinary AP'] = s.trainedClassByLevel.size * 4 - s.ordinarySpent
  setSkillBudget(s, l, cls, race, trained, ownedTomes)
  updateClassTotals(s, data, destinyTomes)
  return { s, b, data, race, iconic, cls, row, book, classLevel, trained, completedHeroic }
}

function applyActiveModifiers(s: Sheet, b: Build, data: Catalog) {
  summarize(s, false, !!b.activelyBlocking, !!b.inReaper, data)
  const passive = new Map(s.totals)
  s.totals.clear()
  summarize(s, true, !!b.activelyBlocking, !!b.inReaper, data)
  if (s.feats.has(greaterRageId) && s.active.has(barbarianRageId)) {
    const name = s.sources.get(greaterRageId)?.feature.name ?? 'Greater Rage'
    addStat(s, 'Melee Power', 10, name, true, 'Barbarian Rage active')
    if (b.mediumArmorEquipped)
      addStat(s, 'Physical Resistance Rating', 10, name, true, 'Barbarian Rage active · Medium armor equipped', {
        mediumArmor: true
      })
  }
  for (const [name, value] of s.totals) {
    const delta = value - (passive.get(name) ?? 0)
    if (delta) s.activeChanges.set(name, delta)
  }
}

function reaperHitPoints(s: Sheet, data: Catalog, inReaper: boolean) {
  const reaperLabel = inReaper ? 'Hit Points' : 'Hit Points (Reaper only)'
  let purchaseHP = 0
  for (const { feature, count, treeName } of s.sources.values()) {
    if (!feature.reaperModeHitPoints) continue
    const hp = feature.reaperModeHitPoints * count
    purchaseHP += hp
    addStat(s, reaperLabel, hp, feature.name, true, treeName)
  }
  if (purchaseHP) {
    const level = trainedCharacterLevel(s)
    const cap = data.reaperRules?.hitPointsFromPurchases.combinedCapsByCharacterLevel.find(
      (row) => level >= row.minimumLevel && (row.maximumLevel === undefined || level <= row.maximumLevel)
    )?.maxHitPoints
    if (cap !== undefined && purchaseHP > cap)
      addStat(s, reaperLabel, cap - purchaseHP, 'Reaper HP cap at level ' + String(level), true)
  }
}

function applySkillTomes(s: Sheet, b: Build, data: Catalog) {
  for (const [key, owned] of Object.entries(b.skillTomes)) {
    const id = Number(key)
    const skill = data.skills.get(id)
    if (!skill) {
      if (owned > 0) s.issues.push({ level: 1, index: -1, reason: 'Remove the unavailable skill tome in Tomes.' })
      continue
    }
    const bonus = effectiveTome(Math.min(owned, maxSkillTome), trainedCharacterLevel(s))
    if (bonus > 0) {
      s.skillTomes.set(id, bonus)
      addStat(s, skill.name, bonus, 'Skill tome', true)
    }
  }
}

function finishSheet(s: Sheet, b: Build, data: Catalog, race: Race | undefined) {
  applyActiveModifiers(s, b, data)
  applyHeroicDurability(s, data)
  if (b.equipmentHP) addStat(s, 'Hit Points', b.equipmentHP, 'Equipment', true)
  reaperHitPoints(s, data, !!b.inReaper)
  applySkillTomes(s, b, data)
  for (const a of abilities) s.stats[a] += s.totals.get(a) ?? 0
  for (const [save, label] of [
    ['will', 'Will Save'],
    ['fortitude', 'Fortitude Save'],
    ['reflex', 'Reflex Save']
  ] as const) {
    s.saves[save] =
      s.baseSaves[save] +
      (race?.saveModifiers?.[save] ?? 0) +
      Math.floor((s.stats[s.saveAbilities[save]] - 10) / 2) +
      (s.totals.get(label) ?? 0)
  }
  return s
}

export function calculate(
  b: Build,
  data: Catalog,
  until = b.levels.length,
  verifiedOnly = false,
  listTraining = false,
  { levelProgress = false }: { levelProgress?: boolean } = {}
) {
  const iconic = b.iconicId === null ? undefined : data.classes.get(b.iconicId)
  const race = data.races.get(iconic?.raceId ?? b.raceId ?? -1)
  const lives = pastLifeProgress(data, b.pastLives)
  const s = initializeSheet(b, data, startingPointBuy(b, race, iconic, lives.qualifyingReincarnations), race)
  const ownedTomes = Object.fromEntries(abilities.map((a) => [a, ownedAbilityTome(b, a)]))
  applyPastLives(s, b, data, lives)
  const { fate, destiny } = pointTomeBonuses(b)
  const unlockedDestinies = destinyUnlockCount(b, data)
  const r = data.destinyRules
  s.fate = fate + unlockedDestinies * r.fatePointsPerDestinyUnlock + Math.floor(lives.epic / r.epicReincarnationsPerFatePoint)
  const levels = b.levels.slice(0, until)
  const featCatalog = listTraining || levelProgress ? [...data.feats.values()] : []
  const lastPlanned = lastPlannedLevel({ levels, plannedLevel: b.plannedLevel })
  const character = { s, b, data, race, iconic, destinyTomes: unlockedDestinies > 0 ? destiny : 0 }
  for (const [i, l] of levels.entries()) {
    s.level = i + 1
    const showTraining = listTraining && s.level === levels.length
    const ctx = prepareLevel(character, l, lastPlanned, showTraining, ownedTomes, lives)
    if (i > 0) applyAbilityTomes(s, ownedTomes)
    s.learnedAtLevelStart = s.learned.length
    const awards = featAwards(ctx)
    replayDecisions(l, ctx, awards, ownedTomes, verifiedOnly)
    if (showTraining) s.abilityAvailable = awards.remaining['Ability increases'] === 1
    if (showTraining || levelProgress) {
      const slots = availableFeatSlots(ctx, awards, featCatalog, showTraining)
      if (levelProgress) recordIncompleteLevel(ctx, awards, slots)
    }
    if (i === 0) applyAbilityTomes(s, ownedTomes)
  }
  return finishSheet(s, b, data, race)
}
// Compare the surviving decisions by identity. Removing a rank shifts later indices on the same level.
export function refundTree(build: Build, treeId: number, data: Catalog, selection?: TreeSelection): Build {
  const removedChoices = new Set<number>()
  const next = {
    ...build,
    ...selection,
    levels: build.levels.map((level) => ({
      ...level,
      decisions: level.decisions.filter((d) => {
        if (d.kind === 'rank' && d.tree === treeId) {
          removedChoices.add(d.choice)
          return false
        }
        return !(selection && d.kind === 'slotTree' && d.tree === treeId)
      })
    }))
  }
  // Remove stance and mantle toggles only when the refunded ranks supplied them.
  if (next.levels.some((l) => l.decisions.some((d) => d.kind === 'toggle' && removedChoices.has(d.id)))) {
    const orphaned = new Set<Decision>()
    for (const issue of calculate(next, data).issues) {
      const d = next.levels[issue.level - 1].decisions[issue.index]
      if (
        d?.kind === 'toggle' &&
        removedChoices.has(d.id) &&
        issue.reason === 'Requires the purchased stance or mantle'
      )
        orphaned.add(d)
    }
    for (const level of next.levels) level.decisions = level.decisions.filter((d) => !orphaned.has(d))
  }
  return next
}

export function removalBlocker(next: Build, current: Build, before: Sheet, data: Catalog) {
  const existing = new Set(before.issues.map((i) => current.levels[i.level - 1].decisions[i.index]))
  for (const issue of calculate(next, data).issues) {
    const decision = next.levels[issue.level - 1].decisions[issue.index]
    if (decision && !existing.has(decision)) return { decision, level: issue.level, reason: issue.reason }
  }
}
function addStat(
  s: Sheet,
  label: string,
  value: number,
  sourceName: string,
  track: boolean,
  detail?: string,
  conditions?: Pick<ModifierContribution, 'bonusType' | 'mediumArmor'>
) {
  s.totals.set(label, (s.totals.get(label) ?? 0) + value)
  if (!track || value === 0) return
  const bonuses = s.modifierSources.get(label) ?? []
  const existing = bonuses.find((bonus) => bonus.name === sourceName && bonus.detail === detail)
  if (existing) existing.value += value
  else bonuses.push({ name: sourceName, value, detail, ...conditions })
  s.modifierSources.set(label, bonuses)
}

const combatStyleHPStat = 268490420
function combatStyleHp(s: Sheet, data: Catalog, cap: number) {
  const hp = s.classHP
  const pool = hp.heroic + hp.postHeroic / 2
  for (const [id, count] of s.feats) {
    const style = data.feats.get(id)
    if (!style) continue
    for (const c of style.statChanges ?? []) {
      if (c.statId !== combatStyleHPStat || c.internal || c.operation !== 'Add' || typeof c.value !== 'number') continue
      const percent = Math.min(cap - hp.stylePercent, count * c.value)
      if (percent <= 0) continue
      hp.stylePercent += percent
      const bonus = Math.floor((pool * hp.stylePercent) / 100)
      addStat(s, 'Hit Points', bonus - hp.styleBonus, style.name, true, String(percent) + '% of eligible class HP')
      addStat(s, 'Combat-style class HP bonus (%)', percent, style.name, true)
      hp.styleBonus = bonus
    }
  }
}

function applyHeroicDurability(s: Sheet, data: Catalog) {
  const hp = s.classHP
  hp.subtotal = hp.heroic + hp.postHeroic
  const feat = s.sources.get(heroicDurabilityId)?.feature
  if (feat) {
    // The export expresses relative rates in percent. Store native rates and keep chance points as points.
    for (const c of feat.statChanges ?? []) {
      if (c.statId === undefined || typeof c.value !== 'number' || c.operation !== 'Add') continue
      s.startingParameters.set(
        c.statId,
        c.unit === 'percent' && c.percentBasis === 'relative' ? c.value / 100 : c.value
      )
    }
    const flat = s.startingParameters.get(268443805) ?? 30
    addStat(s, 'Hit Points', flat, feat.name, true)
    const cap = 100 * (s.startingParameters.get(268490422) ?? 0)
    combatStyleHp(s, data, cap)
    hp.subtotal += flat + hp.styleBonus
  }
  s.combatChance.offhand =
    (s.startingParameters.get(268455854) ?? 0) + (s.totals.get('Offhand Strike Chance (percentage points)') ?? 0)
  s.combatChance.strikethrough =
    (s.startingParameters.get(268484587) ?? 0) + (s.totals.get('Strikethrough Chance (percentage points)') ?? 0)
}

function modifierLabel(c: Change, inReaper: boolean) {
  if (!c.displayName?.trim()) return undefined
  const name = c.displayName + (c.reaperModeOnly && !inReaper ? ' (Reaper only)' : '')
  if (c.unit === 'percent') return name + (c.percentBasis === 'percentagePoints' ? ' (percentage points)' : ' (%)')
  return c.unit === 'multiplier' ? name + ' (×)' : name
}

function replaceSaveAbility(s: Sheet, c: Change, toAbility: string) {
  for (const [key, ability] of Object.entries(s.saveAbilities)) {
    if (c.displayName === key.charAt(0).toUpperCase() + key.slice(1) + ' Save' && ability === c.fromAbility)
      s.saveAbilities[key as keyof Sheet['saveAbilities']] = toAbility
  }
}

function modifierValue(s: Sheet, f: Feature, c: Change, base: number) {
  // U82.1.0 exports +3 for the seven school DCs despite the confirmed +2 effect.
  const amount =
    f.id === 1879307775 &&
    base === 3 &&
    [268447584, 268447586, 268447591, 268447593, 268447596, 268447597, 268447601].includes(c.statId ?? -1)
      ? 2
      : base
  return amount + (c.perCharacterLevel ?? 0) * trainedCharacterLevel(s) + (c.perBaseAttackBonus ?? 0) * s.bab
}

function* activeEnchantments(f: Feature) {
  for (const effect of f.effects ?? []) {
    if (effect.activation !== 'OnExecution') continue
    for (const change of effect.enchantments ?? []) {
      if (
        change.displayName &&
        !f.statChanges?.some((v) => !v.internal && v.displayName === change.displayName && v.value === change.value)
      )
        yield change
    }
  }
}

function summarize(s: Sheet, includeActive: boolean, blocking: boolean, inReaper: boolean, data: Catalog) {
  const typed = new Map<string, Map<string, ModifierContribution>>()

  function applyValue(f: Feature, c: Change, value: number, count: number, detail?: string) {
    const label = modifierLabel(c, inReaper)
    if (!label) return
    if (c.operation === 'Multiply') {
      const before = s.totals.get(label) ?? 0
      const after = (s.totals.get(label) ?? 1) * value ** count
      addStat(
        s,
        label,
        after - before,
        f.name,
        includeActive,
        [detail, '×' + String(value ** count)].filter(Boolean).join(' · ')
      )
      return
    }
    if (c.bonusType && !['Untyped', 'Stacking'].includes(c.bonusType)) {
      const bonuses = typed.get(label) ?? new Map<string, ModifierContribution>()
      const key = c.bonusType + (value < 0 ? ' penalty' : '')
      const previous = bonuses.get(key)
      if (!previous || (value < 0 ? value < previous.value : value > previous.value)) {
        bonuses.set(key, { name: f.name + ' (' + c.bonusType + ')', value, detail, bonusType: c.bonusType })
        typed.set(label, bonuses)
      }
    } else addStat(s, label, value * count, f.name, includeActive, detail)
  }
  function change(f: Feature, c: Change, count: number, detail: string | undefined, active = false) {
    if (c.internal || (c.requiresActiveBlocking && !blocking) || (c.statId === combatStyleHPStat && s.feats.has(f.id)))
      return
    if (c.perEpicOrLegendaryLevel !== undefined) {
      const bonus = epicKiBonus(s, c, data)
      if (bonus && c.displayName) addStat(s, c.displayName, bonus, f.name, includeActive, detail)
      return
    }
    if (c.operation === 'ReplaceAbilityModifier' && c.toAbility && c.fromAbility) {
      replaceSaveAbility(s, c, c.toAbility)
      return
    }
    if (c.operation === 'LogicalOr' && typeof c.value === 'number') {
      const key = c.displayName?.trim()
      if (!key) return
      const before = s.totals.get(key) ?? 0
      addStat(s, key, (before | c.value) - before, f.name, includeActive, detail)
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
    applyValue(f, c, modifierValue(s, f, c, c.value), count, detail)
  }
  function applyFeature(f: Feature, count: number, treeName?: string) {
    if (f.id === heroicDurabilityId) return
    if (
      f.descriptionOnlyMechanics ||
      f.conditionalEffects?.length ||
      f.effects?.some((e) => e.procs?.length) ||
      f.attackFormFeatIds ||
      f.requiredStanceStatId
    )
      s.coverage.add(f.name + ' · see description for conditional or partial mechanics')
    if (f.requiredStanceStatId || f.attackFormFeatIds) return
    const toggle = isSheetToggle(f)
    if (toggle && (!includeActive || !s.active.has(f.id))) return
    const detail = [treeName, toggle ? 'Active' : undefined].filter(Boolean).join(' · ') || undefined
    for (const c of f.statChanges ?? []) change(f, c, count, detail)
    if (!toggle || !s.active.has(f.id)) return
    for (const c of activeEnchantments(f)) change(f, c, count, detail, true)
  }
  for (const { feature, count, treeName } of s.sources.values()) applyFeature(feature, count, treeName)
  for (const [label, group] of typed)
    for (const bonus of group.values())
      addStat(s, label, bonus.value, bonus.name, includeActive, bonus.detail, { bonusType: bonus.bonusType })
}
