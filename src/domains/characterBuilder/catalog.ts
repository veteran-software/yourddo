import type { SheetRules } from './coreStats'
import type { Decision } from './model'
import { loadDatasetFile } from '../../shared/data/loadDataset'

export interface Named {
  iconId?: number
  id: number
  name: string
}
export interface Index extends Named {
  file: string
  kind?: string
  classIds?: number[]
  raceIds?: number[]
  unlockedByRankIds?: number[]
  excludedTreeIds?: number[]
  billingTokenId?: number
  characterUnlockStatId?: number
  accountUnlockStatId?: number
}
export interface ClassLevel {
  awardsBonusFeat?: boolean
  awardsCombatFeat?: boolean
  level: number
  baseAttackBonus: number
  fortitude: number
  reflex: number
  will: number
  grantedFeats?: Named[]
  featOptions?: Named[]
}
export interface Class extends Named {
  hitDie?: number
  description: string
  kind: string
  baseClassId?: number
  startingClassId?: number
  raceId?: number
  classLevels?: ClassLevel[]
  classSkills?: Named[]
  baseSkillPointsPerLevel?: number
  kiAbility?: string
  maximumKiByClassLevel?: number[]
  centeredArmorClassAbility?: string
  spellcasting?: {
    spellbookFile: string
    castingAbility: string
    dcAbility: string
    highestAbilityForSpellPoints?: string[]
    highestAbilityForSpellDC?: string[]
  }
  trainingRestrictions?: { requiresAll?: string[]; excludesCombination?: string[] }[]
}
export interface Race extends Named {
  maleIconId?: number
  femaleIconId?: number
  description: string
  speciesId: number
  iconicClassId?: number
  abilityModifiers?: Record<string, number>
  saveModifiers?: Record<string, number>
  grantedFeats?: Named[]
  racialFeatOptions?: Named[]
  racialPastLifeFeats?: (Named & { rank: number })[]
  bonusSkillPointsPerLevel?: number
  bonusFeatsAtCreation?: number
}
export interface Skill extends Named {
  canUseUntrained: boolean
  classSkillFor: number[]
  keyAbility: string
  description: string
  armorCheckPenaltyMultiplier: number
  requiresAnyOwnedOrTrainingClassId?: number[]
}
export interface Casting {
  spellId: number
  castingId: number
}
export interface Spell extends Named {
  description: string
  castings: Variant[]
  cooldownSeconds?: number
  castingChoices?: Casting[]
}
interface Variant {
  id: number
  spellLevel?: number
  alwaysPrepared?: boolean
  cooldownSeconds?: number
  castingChoices?: Casting[]
  description?: string
}
export interface Book {
  classId: number
  spellsByLevel: Record<string, Casting[]>
  spellPointGainsByClassLevel?: number[]
  slotsByClassLevel?: number[][]
  knownSpellsByClassLevel?: number[][]
}
export interface Requirements {
  rules?: { operation: string; testedPropertyId: number; value: unknown }[]
  traitRequirements?: { propertyId: number; value: number }[]
  characterLevel?: number
  classLevels?: { classId: number; level: number }[]
  classId?: number
  allOfFeatIds?: number[]
  anyOfFeatIds?: number[]
  excludedFeatIds?: number[]
  requiredSpeciesIds?: number[]
  excludedSpeciesIds?: number[]
  baseAttackBonus?: number
  performRanks?: number
  atCreationOnly?: boolean
  minimumAbilityScore?: { ability: string; score: number }
}
export interface Change {
  internal?: boolean
  toAbility?: string
  fromAbility?: string
  statId?: number
  displayName?: string
  operation?: string
  value?: number | boolean
  reaperModeOnly?: boolean
  percentBasis?: string
  unit?: string
  bonusType?: string
  requiresActiveBlocking?: boolean
  perEpicOrLegendaryLevel?: number
  requiresAnyOf?: { classLevelIn: number; activeMantleId: number }
  perCharacterLevel?: number
  unitNeedsReview?: boolean
  weaponGroup?: string
  whileWearing?: string
  perBaseAttackBonus?: number
  doesNotStackWith?: string[]
  valueFrom?: string
  property?: string
}
export interface Effect {
  activation: string
  displayName?: string
  description?: string
  enchantments?: Change[]
  grantedFeatId?: number
  procs?: unknown[]
}
export interface Feature extends Named {
  baseFeatId?: number
  weaponType?: string
  description?: string
  category?: string
  combatFeat?: boolean
  hidden?: boolean
  trainable?: boolean
  maxAcquisitions?: number
  prerequisites?: Requirements
  effects?: Effect[]
  statChanges?: Change[]
  grantedSpells?: ({ id: number; actionId: number } | Casting)[]
  toggleStatId?: number
  requiredStanceStatId?: number
  attackFormFeatIds?: unknown
  conditionalEffects?: {
    scope?: string
    effects?: Effect[]
    rules?: { operation?: string; testedPropertyId?: number; value?: unknown }[]
  }[]
  descriptionOnlyMechanics?: boolean
  apCost?: number
  reaperPointCost?: number
  reaperModeHitPoints?: number
  destinyPointCost?: number
  abilityType?: string
}
export const heroicDurabilityId = 1879057137
export const barbarianRageId = 1879049404
export const greaterRageId = 1879049564

export function isSheetToggle(feature: Feature) {
  return Boolean(feature.toggleStatId) || feature.abilityType === 'destinyMantle' || feature.id === barbarianRageId
}

// These are activation families. A shared stat, prerequisite, or the word "stance" alone does not imply a conflict.
const stanceHeadings = new Map([
  ['Eldritch Blast Shape', 'Eldritch Blast Shape'],
  ['Eldritch Essence Stance', 'Eldritch Essence Stance'],
  ['Imbue Toggle', 'Imbue'],
  ['Arcane Archer Secondary Imbue Toggle', 'Arcane Archer Secondary Imbue'],
  ["Alchemist's Stone Toggle", "Alchemist's Stone"],
  ['Offensive Combat Stance', 'Offensive Combat Stance'],
  ['Defensive Combat Stance', 'Defensive Combat Stance'],
  ['Major Form Toggle', 'Major Form'],
  ['Shroud Toggle', 'Major Form'],
  ['Seasonal Toggle', 'Seasonal Affinity'],
  ...['Arcane', 'Divine', 'Martial', 'Primal', 'Iconic'].map((sphere): [string, string] => {
    const heading = sphere + ' Past Life Stance'
    return [heading, heading]
  })
])

const stanceFamilyById = new Map([
  [1879280460, 'Major Form'], // Shadow Shrouding
  [1879297307, 'Major Form'], // Embrace Death
  [1879150011, 'Defender Stance'], // Stalwart Defense
  [1879180352, 'Defender Stance'], // Sacred Defense
  [1879244966, 'Defender Stance'], // Nature's Defense
  [1879284719, 'Warlock Pact or Aasimar Bond'], // True Patron: Fiend
  [1879242470, 'Warlock Pact or Aasimar Bond'], // Bond of the Fallen
  [1879242474, 'Warlock Pact or Aasimar Bond'], // Bond of the Protector
  [1879242473, 'Warlock Pact or Aasimar Bond'], // Bond of the Scourge
  [1879250233, "Knight's Transformation"], // Sorcerer
  [1879250135, "Knight's Transformation"], // Wizard
  [1879213358, 'Imbue'], // Half-Elf Dilettante: Warlock
  [1879256212, "Alchemist's Stone"] // Stone of the Scholar
])

export function stanceFamily(f: Feature) {
  if (!f.toggleStatId) return
  if (f.name.startsWith('Wild Shape:') || f.name.startsWith('Elemental Apotheosis:')) return 'Major Form'
  if (f.name.startsWith('Pact:')) return 'Warlock Pact or Aasimar Bond'
  return stanceFamilyById.get(f.id) ?? stanceHeadings.get(f.description?.split(':', 1)[0].trim() ?? '')
}

export function stancesConflict(a: Feature, b: Feature) {
  const first = stanceFamily(a)
  const second = stanceFamily(b)
  if (first && first === second) return true
  // Knight's Transformation excludes either option. Enlarge and a blast shape can coexist.
  return (
    (first === "Knight's Transformation" && (second === 'Eldritch Blast Shape' || b.id === 1879060196)) ||
    (second === "Knight's Transformation" && (first === 'Eldritch Blast Shape' || a.id === 1879060196))
  )
}

export interface TreeNode {
  iconId?: number
  name: string
  tier: number
  column: number
  location: number
  prerequisiteLocations?: number[]
  pointsSpentInTree?: number
  ranks: { rank: number; choices: Feature[] }[]
  knownDiscrepancy?: boolean
  abilityType?: string
}
export interface Tree extends Index {
  backgroundIconId?: number
  iconId?: number
  nodes: TreeNode[]
  unlockStatId?: string
}
export function rankCost(tree: Index, choice: Feature) {
  if (tree.kind === 'reaper') return choice.reaperPointCost
  return tree.kind === 'epic-destiny' ? choice.destinyPointCost : choice.apCost
}
export function treeCurrency(tree: Index) {
  if (tree.kind === 'reaper') return 'RP'
  return tree.kind === 'epic-destiny' ? 'DP' : 'AP'
}

interface ReaperRules {
  hitPointsFromPurchases: {
    combinedCapsByCharacterLevel: { minimumLevel: number; maximumLevel?: number; maxHitPoints?: number }[]
  }
}
export interface DestinyRules {
  destinyPointsPerEpicLevel: number
  destinyPointsPerLegendaryLevel: number
  epicPastLivesPerCompletionistPoint: number
  epicReincarnationsPerFatePoint: number
  epicStrikesShareCooldown: boolean
  fateBonusesMinimumCharacterLevel: number
  fatePointsPerDestinyPoint: number
  fatePointsPerDestinyUnlock: number
  maxActiveMantles: number
  maxHitPointsPerFatePoint: number
  maxSpellPointsPerFatePoint: number
  maxSlottedTrees: number
}
export interface SkillRules {
  classSkillCapLevelOffset: number
  classSkillRanksPerPoint: number
  crossClassSkillCapMultiplier: number
  crossClassSkillRanksPerPoint: number
}
type ReadFile = <T>(path: string) => Promise<T>

async function readFiles<T>(files: string[], read: (path: string) => Promise<T>) {
  const results = new Map<string, T>()
  const queue = [...new Set(files)].values()
  async function readNext(): Promise<void> {
    const next = queue.next()
    if (next.done) return
    results.set(next.value, await read(next.value))
    return readNext()
  }
  await Promise.all(Array.from({ length: 8 }, readNext))
  return results
}

export async function loadCharacterCatalog(read: ReadFile = loadDatasetFile) {
  const root = 'character-builder/'
  const manifest = await read<{ system: string; resources: Record<string, string> }>(root + 'manifest.json')
  if (manifest.system !== 'character-builder') throw new Error('Unexpected character package')
  const paths = new Set(Object.values(manifest.resources))
  function file<T>(path: string) {
    if (!paths.has(path)) throw new Error('Unpublished character resource ' + path)
    return read<T>(root + path)
  }
  const index = (key: string) => file<Index[]>(manifest.resources[key])
  async function records<T extends Named>(key: string, grouped = false) {
    const entries = await index(key)
    const groups = await readFiles(
      entries.map((e) => e.file),
      async (path) => {
        const rows = grouped ? await file<T[]>(path) : [await file<T>(path)]
        return new Map(rows.map((r) => [r.id, r]))
      }
    )
    return new Map(
      entries.map((e) => {
        const row = groups.get(e.file)?.get(e.id)
        if (!row || !Number.isSafeInteger(row.id)) throw new Error('Missing ' + e.name + ' in ' + e.file)
        return [e.id, { ...e, ...row }]
      })
    )
  }
  const [
    classes,
    races,
    skills,
    feats,
    spells,
    heroes,
    destinies,
    skillRules,
    destinyRules,
    reaper,
    reaperRules,
    sheetRules
  ] = await Promise.all([
    records<Class>('class-index'),
    records<Race>('race-index'),
    records<Skill>('skill-index'),
    records<Feature>('feat-index', true),
    records<Spell>('spell-index', true),
    index('enhancement-index'),
    index('epic-destiny-index'),
    file<SkillRules>(manifest.resources['skill-training']),
    file<DestinyRules>(manifest.resources['epic-destiny-training']),
    manifest.resources['reaper-index'] ? index('reaper-index') : [],
    manifest.resources['reaper-training'] ? file<ReaperRules>(manifest.resources['reaper-training']) : undefined,
    file<SheetRules>(manifest.resources['character-sheet-rules'])
  ])
  if (sheetRules.abilityModifierRounding !== 'floor' || sheetRules.fractionalRounding !== 'truncateTowardZero')
    throw new Error('Unsupported character sheet rounding rule')
  const durability = feats.get(heroicDurabilityId)
  if (durability)
    durability.description =
      '+30 Maximum Hit Points.\n\nEach qualifying melee combat-style feat adds 25% of HP gained from class levels, up to 100%. Epic and Legendary levels count at half value for this bonus.'
  const books = await readFiles(
    [...classes.values()].flatMap((c) => (c.spellcasting ? [c.spellcasting.spellbookFile] : [])),
    (path) => file<Book>(path)
  )
  const treeIndex = new Map([...heroes, ...destinies, ...reaper].map((t) => [t.id, t]))
  return {
    classes,
    races,
    skills,
    feats,
    spells,
    books,
    skillRules,
    destinyRules,
    reaperRules,
    sheetRules,
    treeIndex,
    trees: new Map<number, Tree>(),
    loadArtwork: async () => {
      const rows = await file<{ id: number; width: number; height: number; pngBase64: string }[]>(
        manifest.resources.icons
      )
      const icons = new Map<number, string>()
      const backgrounds = new Map<number, string>()
      for (const r of rows) {
        if (r.width > r.height) continue
        const images = r.width === r.height ? icons : backgrounds
        images.set(r.id, 'data:image/png;base64,' + r.pngBase64)
      }
      return { icons, backgrounds }
    },
    async loadTree(id: number) {
      const entry = treeIndex.get(id)
      if (!entry) throw new Error('The selected tree is missing from the current catalog.')
      const tree = await file<Tree>(entry.file)
      if (tree.id !== id) throw new Error('Mismatched tree ID')
      return { ...entry, ...tree }
    }
  }
}
export type Catalog = Awaited<ReturnType<typeof loadCharacterCatalog>>
export function resolveCasting(data: Catalog, ref: Casting) {
  const spell = data.spells.get(ref.spellId)
  const variant = spell?.castings.find((v) => v.id === ref.castingId)
  return spell && variant ? { ...spell, ...variant, spellId: spell.id, castingId: variant.id } : undefined
}

export function castingChoiceNames(data: Catalog, spell: Pick<Spell, 'castingChoices'> | undefined) {
  return spell?.castingChoices?.flatMap(choice => {
    const option = data.spells.get(choice.spellId)
    return option ? [option.name] : []
  }) ?? []
}

export function requirementName(id: number, data: Catalog, tree?: Tree) {
  const feat = data.feats.get(id)
  if (feat) return feat.name
  for (const record of tree ? [tree, ...data.trees.values()] : data.trees.values()) {
    for (const node of record.nodes) {
      for (const rank of node.ranks) {
        const choice = rank.choices.find((c) => c.id === id)
        if (choice) return choice.name + ' (rank ' + String(rank.rank) + ')'
      }
    }
  }
  return 'a prerequisite ability whose name is missing from the catalog'
}

export function decisionLabel(d: Decision, data: Catalog) {
  switch (d.kind) {
    case 'ability':
      return d.ability + ' +1'
    case 'tome':
      return d.ability + ' tome +' + String(d.bonus)
    case 'skill':
      return (data.skills.get(d.id)?.name ?? 'Saved skill selection') + ' · ' + String(d.points) + ' skill points'
    case 'feat':
      return (data.feats.get(d.id)?.name ?? 'Saved feat selection') + ' · ' + d.slot
    case 'spell':
      return (d.action ?? 'Spell') + ' · ' + (data.spells.get(d.spellId)?.name ?? 'Saved spell selection')
    case 'slotTree':
      return 'Slot ' + (data.treeIndex.get(d.tree)?.name ?? 'saved destiny selection')
    case 'rank': {
      const node = data.trees.get(d.tree)?.nodes.find((n) => n.location === d.location)
      return (
        (node?.ranks.find((r) => r.rank === d.rank)?.choices.find((c) => c.id === d.choice)?.name ??
          node?.name ??
          'Saved tree selection') +
        ' · Rank ' +
        String(d.rank) +
        ' · ' +
        d.pool
      )
    }
    case 'toggle':
      return (
        (d.active ? 'Activate ' : 'Deactivate ') +
        (data.feats.get(d.id)?.name ??
          [...data.trees.values()]
            .flatMap((t) => t.nodes.flatMap((n) => n.ranks.flatMap((r) => r.choices)))
            .find((c) => c.id === d.id)?.name ??
          'saved stance selection')
      )
  }
}
