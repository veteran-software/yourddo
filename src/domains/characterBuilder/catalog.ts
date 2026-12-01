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
  description: string
  kind: string
  baseClassId?: number
  startingClassId?: number
  raceId?: number
  classLevels?: ClassLevel[]
  classSkills?: Named[]
  baseSkillPointsPerLevel?: number
  spellcasting?: { spellbookFile: string }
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
  cooldownSeconds?: number
  castingChoices?: Casting[]
  description?: string
}
export interface Book {
  classId: number
  spellsByLevel: Record<string, Casting[]>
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
  toAbility?: string
  fromAbility?: string
  statId?: number
  displayName?: string
  operation?: string
  value?: number | boolean
  percentBasis?: string
  unit?: string
  bonusType?: string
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
  destinyPointCost?: number
  abilityType?: string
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
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (const path of queue) results.set(path, await read(path))
    })
  )
  return results
}

export async function loadCharacterCatalog(read: ReadFile = loadDatasetFile) {
  const root = 'character-builder/'
  const manifest = await read<{ system: string; resources: Record<string, string> }>(root + 'manifest.json')
  if (manifest.system !== 'character-builder') throw Error('Unexpected character package')
  const paths = new Set(Object.values(manifest.resources))
  function file<T>(path: string) {
    if (!paths.has(path)) throw Error('Unpublished character resource ' + path)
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
        if (!row || !Number.isSafeInteger(row.id)) throw Error('Missing ' + e.name + ' in ' + e.file)
        return [e.id, { ...e, ...row }]
      })
    )
  }
  const [classes, races, skills, feats, spells, heroes, destinies, skillRules, destinyRules] = await Promise.all([
    records<Class>('class-index'),
    records<Race>('race-index'),
    records<Skill>('skill-index'),
    records<Feature>('feat-index', true),
    records<Spell>('spell-index', true),
    index('enhancement-index'),
    index('epic-destiny-index'),
    file<SkillRules>(manifest.resources['skill-training']),
    file<DestinyRules>(manifest.resources['epic-destiny-training'])
  ])
  const books = await readFiles(
    [...classes.values()].flatMap((c) => (c.spellcasting ? [c.spellcasting.spellbookFile] : [])),
    (path) => file<Book>(path)
  )
  const treeIndex = new Map([...heroes, ...destinies].map((t) => [t.id, t]))
  return {
    classes,
    races,
    skills,
    feats,
    spells,
    books,
    skillRules,
    destinyRules,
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
      if (!entry) throw Error('Unknown tree ' + String(id))
      const tree = await file<Tree>(entry.file)
      if (tree.id !== id) throw Error('Mismatched tree ID')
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
  return spell?.castingChoices?.map((choice) => data.spells.get(choice.spellId)?.name ?? 'Unnamed option') ?? []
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
  return 'Unidentified ability'
}
