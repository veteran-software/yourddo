import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  castingChoiceNames,
  loadCharacterCatalog,
  resolveCasting,
  stanceFamily,
  stancesConflict,
  type Catalog,
  type Feature
} from './catalog'
import { characterExport } from './buildExport'
import { previewQuickStart } from './quickStartPlan'
import { pastLifeProgress, setPastLifeCount } from './pastLives'
import { recommendDestinies } from './destinyRecommendations'
import { lastPlannedLevel, newBuild, newLevel, parseBuild, type Build, type Decision } from './model'
import {
  calculate,
  plannedDestinies,
  destinyUnlockCount,
  eligibleAlignments,
  rankPurchase,
  skillScore,
  skillTraining,
  refundTree,
  removalBlocker,
  treeProblem
} from './sheet'

it('counts class training and later decisions toward the last planned level', () => {
  const { levels } = newBuild()
  expect(lastPlannedLevel(levels)).toBe(0)
  levels[0].classId = 1879048302
  levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1 })
  expect(lastPlannedLevel(levels)).toBe(21)
  levels[20].decisions = []
  expect(lastPlannedLevel(levels)).toBe(1)
})

it('round-trips build decisions and rejects invalid imported purchases', () => {
  const b = newBuild()
  b.levels[0].decisions.push({ kind: 'rank', tree: 1, location: 2, rank: 3, choice: 4, pool: 'Racial AP' })
  expect(parseBuild(JSON.stringify(b))).toEqual(b)
  expect(() =>
    parseBuild(JSON.stringify({ ...b, levels: [{ ...b.levels[0], decisions: [{ kind: 'rank' }] }] }))
  ).toThrow()
})
it('opens a full 36-level plan and upgrades shorter saves without keeping player-entered awards', () => {
  const b = newBuild()
  expect(b.levels).toHaveLength(36)
  const decisions: Decision[] = [{ kind: 'ability', ability: 'Intelligence' }]
  const saved = parseBuild(
    JSON.stringify({
      ...b,
      tomes: undefined,
      reaperPoints: undefined,
      levels: [{ classId: 123, decisions, allowances: { General: 4 } }]
    })
  )
  expect(saved.levels).toHaveLength(36)
  expect(saved.levels[0]).toEqual({ classId: 123, decisions })
  expect(saved.levels[35]).toEqual(newLevel())
  expect(saved.tomes).toEqual({})
  expect(saved.reaperPoints).toBe(0)
})

// Uses the same release and resource loader as the page. Enable alongside the Gear Planner CDN checks.
describe.runIf(import.meta.env.VITE_GEAR_PLANNER_CDN === '1')('published character package', () => {
  let data: Catalog
  const warlock = 1879098842,
    wizard = 1879048206,
    fighter = 1879048302,
    sorcerer = 1879048203
  const scholar = 1879212774,
    magus = 1879263449,
    angel = 1879263443
  beforeAll(async () => {
    const native = globalThis.fetch
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      native(input.replace('/data-cdn/', 'https://cdn.yourddo.com/'), init)
    )
    data = await loadCharacterCatalog()
    for (const id of [scholar, magus, angel]) data.trees.set(id, await data.loadTree(id))
  }, 60000)
  afterAll(() => vi.unstubAllGlobals())
  function build(classes: number[]): Build {
    return { ...newBuild(), raceId: 1879048432, levels: classes.map((id) => newLevel(id)) }
  }
  function rank(tree: number, location: number, n = 1, branch = 0): Extract<Decision, { kind: 'rank' }> {
    const treeKind = data.treeIndex.get(tree)?.kind
    const node = data.trees.get(tree)?.nodes.find((v) => v.location === location)
    const choice = node?.ranks.find((v) => v.rank === n)?.choices[branch]
    if (!choice) throw Error('Purchase absent from published roster')
    return {
      kind: 'rank',
      tree,
      location,
      rank: n,
      choice: choice.id,
      pool: treeKind === 'reaper' ? 'Reaper Points' : treeKind === 'epic-destiny' ? 'Destiny Points' : 'Ordinary AP'
    }
  }
  it('applies Heroic Durability once and caps only the class-level HP pool', () => {
    const b = build(Array<number>(10).fill(fighter))
    b.abilities.Dexterity = 17
    b.abilities.Strength = 17
    const replay = () => calculate(b, data, 10, true)
    const base = replay()
    expect(base.classHP).toMatchObject({ heroic: 100, subtotal: 130, stylePercent: 0 })
    expect(base.combatChance).toEqual({ offhand: 20, strikethrough: 20 })
    expect(base.startingParameters.get(268458400)).toBe(2.6)
    expect(base.startingParameters.get(268484567)).toBe(0.7)
    expect(
      [...base.totals.keys()].filter((k) =>
        /Rune Arm|Crossbow Reload|Offhand Strike Chance|Base Hit Point Bonus Cap|Shot on the Run Activation/.test(k)
      )
    ).toEqual([])
    const multi = calculate(build([fighter, wizard]), data)
    expect(multi.feats.get(1879057137)).toBe(1)
    expect(multi.modifierSources.get('Hit Points')?.filter((v) => v.name === 'Heroic Durability')).toMatchObject([
      { value: 30 }
    ])
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049050 })
    expect(replay().classHP.subtotal).toBe(155)
    expect(replay().combatChance.offhand).toBe(40)
    expect(replay().totals.get('Offhand Strike Chance (percentage points)')).toBe(20)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879052609 })
    b.levels[2].decisions.push({ kind: 'feat', slot: 'General', id: 1879052676 })
    b.levels[5].decisions.push({ kind: 'feat', slot: 'General', id: 1879049051 })
    expect(replay().classHP.subtotal).toBe(230)
    b.levels[8].decisions.push({ kind: 'feat', slot: 'General', id: 1879052610 })
    const capped = replay()
    expect(capped.issues).toEqual([])
    expect(capped.classHP).toMatchObject({ stylePercent: 100, styleBonus: 100, subtotal: 230 })
    b.equipmentHP = 53
    expect(replay().classHP).toEqual(capped.classHP)
    expect(replay().totals.get('Hit Points')).toBe((capped.totals.get('Hit Points') ?? 0) + 53)
    b.levels.push(
      ...Array.from({ length: 10 }, () => newLevel(fighter)),
      ...Array.from({ length: 12 }, () => newLevel())
    )
    expect(calculate(b, data, 30).classHP).toMatchObject({
      heroic: 200,
      postHeroic: 100,
      styleBonus: 250,
      subtotal: 580
    })
    expect(calculate(b, data, 32).classHP).toMatchObject({
      heroic: 200,
      postHeroic: 120,
      styleBonus: 260,
      subtotal: 610
    })
  })

  it('filters internal stat changes on independently trained feats without hiding real bonuses that share their IDs', () => {
    const jumpFocus = data.feats.get(1879052461)
    if (!jumpFocus) throw Error('Missing Skill Focus: Jump')
    const feats = new Map(data.feats)
    feats.set(jumpFocus.id, {
      ...jumpFocus,
      statChanges: [
        { statId: 268438125, displayName: 'Internal activation', internal: true, operation: 'Add', value: 3 },
        { statId: 268438125, displayName: 'Independent activation bonus', operation: 'Add', value: 2 },
        {
          statId: 268458397,
          displayName: 'Rune Arm: Charge Rate',
          operation: 'Add',
          unit: 'percent',
          percentBasis: 'relative',
          value: 5
        }
      ]
    })
    const b = build([fighter])
    b.levels[0].decisions.push({ kind: 'feat', id: jumpFocus.id, slot: 'General' })
    const s = calculate(b, { ...data, feats }, 1, true)
    expect(s.totals.has('Internal activation')).toBe(false)
    expect(s.totals.get('Independent activation bonus')).toBe(2)
    expect(s.totals.get('Rune Arm: Charge Rate (%)')).toBe(5)
    expect(s.modifierSources.get('Rune Arm: Charge Rate (%)')?.map((bonus) => bonus.name)).toEqual([jumpFocus.name])
  })

  it('counts automatic style grants and repeated Natural Fighting acquisitions from the catalog', () => {
    const rangerId = 1879048304
    const ranger = build([rangerId, rangerId])
    expect(calculate(ranger, data).classHP.stylePercent).toBe(25)
    const druid = build(Array<number>(9).fill(1879141083))
    for (const level of [3, 6, 9])
      druid.levels[level - 1].decisions.push({ kind: 'feat', slot: 'General', id: 1879161084 })
    const s = calculate(druid, data, 9, true)
    expect(s.feats.get(1879161084)).toBe(3)
    expect(s.classHP.stylePercent).toBe(75)
    druid.levels.push(...Array.from({ length: 11 }, () => newLevel(1879141083)), newLevel(), newLevel())
    druid.levels[21].decisions.push({ kind: 'feat', slot: 'Destiny', id: 1879268086 })
    const perfect = calculate(druid, data, 22)
    expect(perfect.feats.has(1879268086)).toBe(true)
    expect(perfect.classHP.stylePercent).toBe(100)
  })

  it('attributes Greater Rage only while raging and gates PRR on medium armor', () => {
    const b = build(Array<number>(11).fill(1879048299))
    const power = (s: ReturnType<typeof calculate>, stat: string) =>
      s.modifierSources
        .get(stat)
        ?.filter((v) => v.name === 'Greater Rage')
        .map((v) => v.value) ?? []
    const check = (melee: number[], prr: number[]) => {
      const s = calculate(b, data, 11, true)
      expect(s.issues).toEqual([])
      expect(power(s, 'Melee Power')).toEqual(melee)
      expect(power(s, 'Physical Resistance Rating')).toEqual(prr)
    }
    check([], [])
    b.levels[10].decisions.push({ kind: 'toggle', id: 1879049404, active: true })
    check([10], [])
    b.mediumArmorEquipped = true
    check([10], [10])
    b.levels[10].decisions.push({ kind: 'toggle', id: 1879049404, active: false })
    check([], [])
    b.levels[0].decisions.push({ kind: 'toggle', id: 1879049404, active: true })
    expect(power(calculate(b, data, 1, true), 'Melee Power')).toEqual([])
  })
  it('trains all three Reaper trees from level 4 using a shared RP budget and Reaper-only bonuses', async () => {
    const trees = [...data.treeIndex.values()].filter((tree) => tree.kind === 'reaper')
    expect(trees.map((tree) => tree.name).sort()).toEqual(['Dire Thaumaturge', 'Dread Adversary', 'Grim Barricade'])
    for (const tree of trees) data.trees.set(tree.id, await data.loadTree(tree.id))
    const [dire, dread, grim] = [...trees].sort((a, b) => a.name.localeCompare(b.name)).map((t) => t.id)
    const b = build(Array<number>(6).fill(fighter))
    b.reaperPoints = 10
    const core = rank(dire, 31)
    b.levels[2].decisions = [core]
    const early = calculate(b, data, 3)
    expect(early.issues.at(-1)?.reason).toContain('level 4')
    expect(early.spent.size).toBe(0)
    expect(early.pools['Reaper Points']).toBe(0)
    b.levels[2].decisions = []
    b.levels[3].decisions = [
      core,
      rank(dread, 31),
      rank(grim, 31),
      rank(grim, 4),
      rank(grim, 3),
      rank(grim, 1),
      rank(grim, 1, 2, 0),
      rank(dire, 1),
      rank(dire, 1, 2)
    ]
    const s = calculate(b, data, 4)
    expect(s.issues).toEqual([])
    expect(s.pools['Reaper Points']).toBe(0)
    expect(s.pools['Ordinary AP']).toBe(16)
    expect(s.saves).toEqual(calculate(build(Array<number>(4).fill(fighter)), data).saves)
    expect(s.stats.Constitution).toBe(8)
    expect(s.totals.get('Constitution (Reaper only)')).toBe(1)
    expect(s.totals.get('Hit Points (Reaper only)')).toBe(50)
    expect(calculate(b, data, 6).totals.get('Hit Points (Reaper only)')).toBeGreaterThan(50)
    const reaperBonuses = s.modifierSources.get('Hit Points (Reaper only)') ?? []
    expect(reaperBonuses.some((bonus) => bonus.detail === data.trees.get(dread)?.name)).toBe(true)
    expect(reaperBonuses.find((bonus) => bonus.name === 'Reaper HP cap at level 4')?.value).toBeLessThan(0)
    for (const [label, total] of s.totals) {
      const sources = s.modifierSources.get(label) ?? []
      expect(
        sources.reduce((sum, source) => sum + source.value, 0),
        label
      ).toBeCloseTo(total)
    }
    expect(s.totals.get('Maximum Reaper Charges')).toBe(1)
    expect(rankPurchase(rank(dire, 1, 3), s, b, data)).toContain('Costs 1 Reaper Points')
    expect(rankPurchase({ ...rank(dire, 1, 3), pool: 'Ordinary AP' }, s, b, data)).toContain('incompatible')
    expect(parseBuild(JSON.stringify(b)).reaperPoints).toBe(10)
    for (const report of [characterExport(b, data, s).forum, characterExport(b, data, s).discord]) {
      for (const tree of trees) expect(report).toContain(tree.name)
      expect(report).toContain('Reaper trees')
      expect(report).toContain('6 RP')
    }
    expect(calculate(refundTree(b, grim, data), data, 4).pools['Reaper Points']).toBe(6)
  })
  it('trains tier five and the final core in all three Reaper trees independently', async () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(...Array.from({ length: 10 }, () => newLevel()))
    const trees = await Promise.all(
      [...data.treeIndex.values()].filter((t) => t.kind === 'reaper').map((t) => data.loadTree(t.id))
    )
    expect(trees).toHaveLength(3)
    const catalog = { ...data, trees: new Map(data.trees) }
    for (const tree of trees) {
      catalog.trees.set(tree.id, tree)
      const nodes = [...tree.nodes].sort(
        (left, right) =>
          (left.pointsSpentInTree ?? 0) - (right.pointsSpentInTree ?? 0) ||
          left.tier - right.tier ||
          left.location - right.location
      )
      for (const node of nodes) {
        for (const r of node.ranks) {
          const choice = r.choices[0]
          b.reaperPoints += choice.reaperPointCost ?? 0
          b.levels[29].decisions.push({
            kind: 'rank',
            tree: tree.id,
            location: node.location,
            rank: r.rank,
            choice: choice.id,
            pool: 'Reaper Points'
          })
        }
      }
    }
    const s = calculate(b, catalog)
    expect(s.issues).toEqual([])
    expect(s.pools['Reaper Points']).toBe(0)
    expect(s.tierFive).toEqual({ heroic: null, destiny: null })
    expect(s.capstone).toBeNull()
    for (const t of trees) {
      expect(s.ranks.has(String(t.id) + '/21')).toBe(true)
      expect(s.ranks.has(String(t.id) + '/36')).toBe(true)
    }
  })
  it.each([
    ['Acolyte of the Skin', 'Glare of the Pit', 'Heretical Lore'],
    ['Arcane Trickster', 'Mage Hand: Presto!', 'Hip Flask'],
    ['Blight Caster', 'Poisoned Thorns', 'Beast Form Mastery'],
    ['Dark Apostate', 'Transcend Darkness', 'Master of Shadows'],
    ['Dark Hunter', 'Ferocity', 'Horizon Shot'],
    ['Dragon Disciple', 'Touch of Death', 'To Seek Perfection'],
    ['Dragon Lord', 'Reinforced Armor', 'Sunder Soul'],
    ['Sacred Fist', 'Hardy Defense', 'Ultimate Flame'],
    ['Stormsinger', 'Eye of the Storm', 'Skaldic Scream'],
    ['Wild Mage', 'Wildstrike', 'Elemental Apotheosis: Fire']
  ])('trains split-tree enhancement goals as %s', async (name, tierName, coreName) => {
    const cls = [...data.classes.values()].find((c) => c.kind === 'archetype' && c.name === name)
    if (!cls) throw Error('Missing archetype ' + name)
    const entries = [...data.treeIndex.values()].filter((t) => t.kind === 'class' && t.classIds?.includes(cls.id))
    const trees = await Promise.all(entries.map((t) => data.loadTree(t.id)))
    const catalog = { ...data, trees: new Map(trees.map((t) => [t.id, t])) }
    const goals = trees.flatMap((tree) =>
      tree.nodes
        .filter((n) => n.tier === 5 || n.tier === 0)
        .flatMap((node) =>
          node.ranks[0].choices
            .filter((c) => c.name === (node.tier === 5 ? tierName : coreName))
            .map((c) => ({ tree, node, choice: c.id }))
        )
    )
    expect(goals).toHaveLength(2)
    const { sheet } = previewQuickStart(newBuild(), catalog, {
      raceId: 1879048432,
      classId: cls.id,
      primary: null,
      secondary: null,
      increases: null,
      skills: name === 'Stormsinger' ? [1879048609] : [],
      through: 20,
      goals
    })
    expect(sheet.issues).toEqual([])
    expect(sheet.tierFive.heroic?.id).toBe(goals.find((g) => g.node.tier === 5)?.tree.id)
    expect(sheet.capstone?.id).toBe(goals.find((g) => g.node.tier === 0)?.tree.id)
    expect(goals.every((g) => sheet.ownedChoices.has(g.choice))).toBe(true)
  })
  it('counts Arcane Trickster levels for Tier 5 and capstone purchases in its class trees', async () => {
    const trickster = 1879301942
    const entries = [...data.treeIndex.values()].filter((t) => t.kind === 'class' && t.classIds?.includes(trickster))
    const trees = await Promise.all(entries.map((t) => data.loadTree(t.id)))
    const catalog = { ...data, trees: new Map(trees.map((t) => [t.id, t])) }
    expect(trees.map((t) => t.name).sort()).toEqual(['Arcane Trickster (Rog)', 'Mechanic (Rog)', 'Thief-Acrobat (Rog)'])
    for (const tierTree of trees) {
      const tier = tierTree.nodes.find((n) => n.tier === 5)
      if (!tier) throw Error('Missing Tier 5 in ' + tierTree.name)
      for (const coreTree of trees) {
        const core = coreTree.nodes.find((n) => n.tier === 0 && n.pointsSpentInTree === 40)
        if (!core) throw Error('Missing capstone in ' + coreTree.name)
        const goals = [
          { tree: tierTree, node: tier, choice: tier.ranks[0].choices[0].id },
          { tree: coreTree, node: core, choice: core.ranks[0].choices[0].id }
        ]
        const { build: draft, sheet } = previewQuickStart(newBuild(), catalog, {
          raceId: 1879048432,
          classId: trickster,
          primary: null,
          secondary: null,
          increases: null,
          skills: [],
          through: 20,
          goals
        })
        expect(sheet.tierFive.heroic?.id).toBe(tierTree.id)
        expect(sheet.capstone?.id).toBe(coreTree.id)
        expect(goals.every((g) => sheet.ownedChoices.has(g.choice))).toBe(true)
        expect(sheet.issues).toEqual([])
        if (coreTree.id !== tierTree.id) {
          expect(sheet.spent.get(coreTree.id)).toBe(41)
          expect(sheet.spent.get(tierTree.id)).toBe(30 + (tier.ranks[0].choices[0].apCost ?? 0))
        }
        draft.levels[19].classId = fighter
        expect(calculate(draft, catalog, 20).capstone).toBeNull()
      }
    }
  })
  it('previews a Warlock caster with two enhancement goals and preserves hand-picked levels', async () => {
    const base = newBuild()
    base.levels[3].decisions.push({ kind: 'ability', ability: 'Intelligence' })
    const original = structuredClone(base)
    const soul = [...data.treeIndex.values()].find((tree) => tree.name.startsWith('Soul Eater'))
    if (!soul) throw Error('Missing Soul Eater tree')
    const soulTree = await data.loadTree(soul.id)
    const catalog = { ...data, trees: new Map(data.trees).set(soul.id, soulTree) }
    const goals = [
      [soul.id, 'Eldritch Wave'],
      [scholar, 'Heretical Lore']
    ].map(([id, name]) => {
      const tree = catalog.trees.get(Number(id))
      const node = tree?.nodes.find((n) => n.name === name)
      if (!tree || !node) throw Error('Missing Warlock enhancement ' + String(name))
      return { tree, node, choice: node.ranks[0].choices[0].id }
    })
    const priorities = ['Spellcraft', 'Use Magic Device'].map((name) => {
      const skill = [...data.skills.values()].find((s) => s.name === name)
      if (!skill) throw Error('Missing skill ' + name)
      return skill.id
    })
    const settings = {
      raceId: 1879048432,
      classId: warlock,
      primary: 'Charisma',
      secondary: 'Constitution',
      increases: 'Charisma',
      skills: priorities,
      through: 36,
      goals
    }
    const { build: draft, sheet, paths } = previewQuickStart(base, catalog, settings)
    expect(base).toEqual(original)
    expect(sheet.issues).toEqual([])
    expect(sheet.pending).toEqual([])
    expect(sheet.tierFive.heroic?.id).toBe(soul.id)
    expect(sheet.capstone?.id).toBe(scholar)
    expect(sheet.spent.get(soul.id)).toBe(32)
    expect(sheet.spent.get(scholar)).toBe(41)
    expect(sheet.pools['Ordinary AP']).toBe(7)
    const allTierFive = soulTree.nodes
      .filter((n) => n.tier === 5)
      .map((node) => ({ tree: soulTree, node, choice: node.ranks[0].choices[0].id }))
    const combined = [goals[1], ...allTierFive]
    for (const order of [combined, [...combined].reverse()]) {
      const result = previewQuickStart(newBuild(), catalog, {
        ...settings,
        primary: null,
        secondary: null,
        increases: null,
        skills: [],
        goals: order
      })
      expect(result.sheet.spent.get(soul.id)).toBe(38)
      expect(result.sheet.spent.get(scholar)).toBe(41)
      expect(result.sheet.pools['Ordinary AP']).toBe(1)
      expect(result.sheet.issues).toEqual([])
      expect(result.build.abilities).toEqual(newBuild().abilities)
      expect(result.build.levels.flatMap((l) => l.decisions).every((d) => d.kind === 'rank')).toBe(true)
    }
    expect(paths.every((p) => p.purchases.length > 1)).toBe(true)
    expect(draft.levels[3].decisions.filter((d) => d.kind === 'ability')).toEqual(original.levels[3].decisions)
    expect(draft.levels[35].decisions).toContainEqual({ kind: 'ability', ability: 'Charisma' })
    expect(priorities.every((id) => (sheet.skills.get(id) ?? 0) > 0)).toBe(true)
    expect(previewQuickStart(draft, catalog, settings).build).toEqual(draft)
  })
  it('derives Heroic and Racial Completionist from past lives and awards each at its level', () => {
    const b = build([fighter, fighter, fighter])
    const { rows } = pastLifeProgress(data, [])
    const baseLives = rows.Heroic.filter((row) => !row.name.includes('(')).map((row) => row.id)
    expect(baseLives).toHaveLength(15)
    expect(rows.Heroic).toHaveLength(25)
    expect(rows.Racial).toHaveLength(17)
    expect(rows.Iconic).toHaveLength(12)
    const heroic = baseLives.filter((id) => id !== 1879103409).concat(1879289416)
    b.pastLives = heroic
    const partial = calculate(b, data, 2)
    expect(partial.feats.has(1879106761)).toBe(false)
    expect(calculate(b, data, 3).automatic.get(1879106761)).toEqual([3])
    b.pastLives = [...heroic, ...rows.Racial.flatMap((row) => row.ids)]
    const sheet = calculate(b, data, 3)
    expect(sheet.automatic.get(1879238428)).toEqual([1])
    expect(sheet.pools['Racial AP']).toBe(17)
    expect(sheet.totals.get('Jump')).toBeGreaterThanOrEqual(4)
    const human = rows.Racial.find((row) => row.name === 'Human')
    if (!human) throw Error('Missing Human racial past life')
    const restored = parseBuild(JSON.stringify(b))
    restored.pastLives = setPastLifeCount(restored.pastLives, human, 2)
    const adjusted = calculate(restored, data)
    expect(adjusted.feats.has(1879238428)).toBe(false)
    expect(adjusted.pools['Racial AP']).toBe(16)
    expect(human.ids.map((id) => adjusted.feats.get(id) ?? 0)).toEqual([1, 1, 0])
  })
  it('tracks unfinished choices by level and clears the marker when available training is complete', () => {
    const b = build(Array<number>(20).fill(wizard))
    b.levels.push(...Array.from({ length: 4 }, () => newLevel()))
    const progress = () => calculate(b, data, undefined, false, false, { levelProgress: true }).incompleteLevels
    expect(progress().get(4)).toEqual(['Choose an ability increase', 'Spend remaining skill points'])
    expect(progress().get(22)).toContain('Choose feats (Destiny)')
    expect(progress().has(23)).toBe(false)
    b.levels[3].decisions = [
      { kind: 'ability', ability: 'Strength' },
      { kind: 'skill', id: 1879048601, points: 2 }
    ]
    expect(progress().has(4)).toBe(false)
    b.levels[3].decisions.shift()
    expect(progress().get(4)).toEqual(['Choose an ability increase'])
  })

  it('tracks published spell-learning awards at the class level where they increase', () => {
    const b = build([warlock, warlock, warlock])
    const progress = () => calculate(b, data, undefined, false, false, { levelProgress: true }).incompleteLevels
    expect(progress().get(2)).toContain('Choose spells')
    expect(progress().get(3)).not.toContain('Choose spells')
    const initial = calculate(b, data, 1)
    const book = data.books.get(data.classes.get(warlock)?.spellcasting?.spellbookFile ?? '')
    const options = book?.spellsByLevel[1]?.filter((ref) => !initial.granted.has(ref.castingId))
    if (!options || options.length < 2) throw Error('Missing Warlock spell choices')
    b.levels[0].decisions.push({ kind: 'spell', ...options[0] })
    b.levels[1].decisions.push({ kind: 'spell', ...options[1] })
    expect(progress().get(2)).not.toContain('Choose spells')
  })

  it('starts a Dark Bargainer as one Warlock with its linked race and spellbook', () => {
    const b = build([wizard])
    b.iconicId = 1879297150
    const origin = data.classes.get(b.iconicId)
    expect(data.races.get(origin?.raceId ?? 0)?.name).toBe('Dhampir Dark Bargainer')
    const s = calculate(b, data)
    expect([...s.classes]).toEqual([[warlock, 1]])
    expect(s.stats.Charisma).toBe(9)
    expect(data.books.get(data.classes.get(warlock)?.spellcasting?.spellbookFile ?? '')?.classId).toBe(warlock)
  })
  it('reads all twelve iconic origins and Drow modifiers from the current package for starting point buy', () => {
    const b = build([wizard])
    const origins = [...data.classes.values()].filter((c) => c.kind === 'iconic')
    expect(origins).toHaveLength(12)
    for (const origin of origins) {
      b.iconicId = origin.id
      expect(calculate(b, data).pointBuy).toMatchObject({ tier: 'First life', budget: 32 })
    }
    b.iconicId = null
    b.raceId = 1879071100
    b.abilities.Intelligence = 16
    const sheet = calculate(parseBuild(JSON.stringify(b)), data, 1)
    expect(sheet.pointBuy).toMatchObject({ budget: 28, spent: 10, remaining: 18 })
    expect(sheet.stats).toMatchObject({ Intelligence: 18, Constitution: 6, Dexterity: 10, Charisma: 10 })
  })
  const optionsAt = (b: Build, level: number) => calculate(b, data, level, false, true)
  function offers(b: Build, level: number, slot: Extract<Decision, { kind: 'feat' }>['slot'], id: number) {
    return (
      optionsAt(b, level)
        .featOptions.get(slot)
        ?.some((f) => f.id === id) ?? false
    )
  }
  it('commits to a family on entry and rejects a fourth heroic class in both picker and replay', () => {
    for (const prefix of [[], [wizard], [wizard, warlock]]) {
      const b = build([...prefix, fighter, 1879289395])
      const n = b.levels.length
      expect(optionsAt(b, n).classOptions.map((c) => c.id)).not.toContain(1879289395)
      expect(calculate(b, data).issues[0]).toMatchObject({
        level: n,
        reason: 'Dragon Lord shares a class family with Fighter'
      })
    }
    const fourth = build([wizard, warlock, fighter, sorcerer])
    expect(calculate(fourth, data).issues[0].reason).toContain('fourth heroic class')
    const iconic = build([1879290973, fighter])
    iconic.iconicId = 1879291709
    iconic.raceId = 1879290673
    const s = calculate(iconic, data)
    expect(s.issues).toEqual([])
    expect([...s.classes]).toEqual([
      [1879290973, 1],
      [fighter, 1]
    ])
  })
  it('intersects class and pact alignments and validates exact pact species', () => {
    const monk = 1879075829,
      druid = 1879141083,
      paladin = 1879048303
    const b = build([monk, druid])
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Neutral'])
    b.alignment = 'Lawful Neutral'
    expect(calculate(b, data).issues).toEqual([])
    b.alignment = 'Lawful Good'
    expect(calculate(b, data).issues[0].level).toBe(2)
    for (const pair of [
      [paladin, druid],
      [monk, 1879048300],
      [paladin, 1879048299]
    ])
      expect(eligibleAlignments(build(pair), data)).toEqual([])
    const pact = build([warlock, monk])
    pact.levels[0].decisions = [{ kind: 'feat', slot: 'Class', id: 1879212757 }]
    expect(eligibleAlignments(pact, data)).toEqual([])
    expect(calculate(pact, data).issues[0].level).toBe(2)
    pact.alignment = 'Lawful Neutral'
    expect(calculate(pact, data).issues[0]).toMatchObject({ level: 1, index: 0, reason: 'Excludes Lawful alignment' })
    pact.levels[0].decisions = []
    for (const [alignment, exclusions] of [
      ['Lawful Good', [1879212757, 1879212760, 1879260942]],
      ['Chaotic Neutral', [1879260943]]
    ] as const) {
      pact.alignment = alignment
      for (const id of exclusions) expect(offers(pact, 1, 'Class', id)).toBe(false)
      for (const id of [1879212768, 1879260939]) expect(offers(pact, 1, 'Class', id)).toBe(true)
    }
    pact.raceId = 1879297064
    expect(offers(pact, 1, 'Class', 1879297823)).toBe(false)
    pact.iconicId = 1879297150
    pact.raceId = 1879297063
    expect(offers(pact, 1, 'Class', 1879297823)).toBe(true)
  })
  it('checks existing body feats against Druidic Oath when entering Druid', () => {
    for (const id of [1879056423, 1879056424]) {
      const b = build([fighter, 1879141083])
      b.raceId = 1879048436
      expect(offers(b, 1, 'General', id)).toBe(true)
      b.levels[0].decisions = [{ kind: 'feat', slot: 'General', id }]
      const replay = optionsAt(b, 2)
      expect(replay.classOptions.map((c) => c.id)).not.toContain(1879141083)
      expect(replay.issues[0].level).toBe(2)
      expect(replay.issues[0].reason).toContain('Druidic Oath')
      b.levels = [newLevel(1879141083)]
      expect(offers(b, 1, 'General', id)).toBe(false)
    }
  })
  it('adds cumulative class rows once and opens spell tiers only on the Wizard row', () => {
    const b = build([fighter, wizard, wizard, wizard])
    expect(calculate(b, data, 2)).toMatchObject({ bab: 1, baseSaves: { fortitude: 2, reflex: 0, will: 2 } })
    const ref = data.books.get(data.classes.get(wizard)?.spellcasting?.spellbookFile ?? '')?.spellsByLevel[2]?.[0]
    if (!ref) throw Error('Missing level-2 Wizard spell')
    for (const i of [2, 3]) b.levels[i].decisions.push({ kind: 'spell', ...ref })
    const replay = calculate(b, data)
    expect(replay.issues).toEqual([{ level: 3, index: 0, reason: 'Spell level 2 unavailable at Wizard 2' }])
    expect(replay.learned.map((x) => x.castingId)).toEqual([ref.castingId])
  })
  it('separates class grants and elective prerequisites for fighting styles and Monk forms', () => {
    const ranger = build(Array<number>(11).fill(1879048304))
    const s = calculate(ranger, data)
    for (const [id, n] of [
      [1879049050, 2],
      [1879049051, 6],
      [1879052607, 11]
    ])
      expect(s.automatic.get(id)).toEqual([n])
    const b = build(Array<number>(6).fill(fighter))
    const improved = 1879049051
    b.abilities.Dexterity = 17
    expect(offers(b, 6, 'General', improved)).toBe(false)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049050 })
    expect(offers(b, 4, 'Class', improved)).toBe(false)
    expect(offers(b, 6, 'General', improved)).toBe(true)
    b.abilities.Dexterity = 16
    expect(offers(b, 6, 'General', improved)).toBe(false)
    const m = build([1879075829, ...Array<number>(5).fill(fighter)])
    m.alignment = 'Lawful Neutral'
    expect(offers(m, 6, 'General', 1879180277)).toBe(true)
    expect(calculate(m, data).automatic.has(1879180277)).toBe(false)
    m.levels = Array.from({ length: 18 }, () => newLevel(1879075829))
    const monk = calculate(m, data)
    for (const [id, n] of [
      [1879180277, 6],
      [1879180287, 12],
      [1879180273, 18]
    ])
      expect(monk.automatic.get(id)).toEqual([n])
    const rogue = calculate(build([fighter, 1879048305, 1879048305]), data)
    expect(rogue.automatic.get(1879049690)).toEqual([3])
    const f = build(Array<number>(20).fill(fighter))
    for (let n = 1; n <= 20; n++) expect(optionsAt(f, n).featOptions.has('Class')).toBe(n === 1 || n % 2 === 0)
  })
  it('uses separate Epic, Destiny and Scion slots and the effective generic Epic Spell Focus record', () => {
    const b = build(Array<number>(20).fill(warlock))
    b.levels.push(...Array.from({ length: 16 }, () => newLevel()))
    expect(offers(b, 21, 'Epic', 1879213470)).toBe(false)
    expect(offers(b, 21, 'Destiny', 1879213468)).toBe(false)
    for (const n of [22, 25, 28, 31, 34]) expect(offers(b, n, 'Destiny', 1879213468)).toBe(true)
    expect(offers(b, 30, 'Legendary', 1879217599)).toBe(true)
    expect(offers(b, 31, 'Legendary', 1879217599)).toBe(false)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879048480 })
    expect(offers(b, 21, 'Epic', 1879307775)).toBe(false)
    b.levels[2].decisions.push({ kind: 'feat', slot: 'General', id: 1879074971 })
    expect(offers(b, 21, 'Epic', 1879307775)).toBe(true)
    expect(offers(b, 21, 'Epic', 1879144863)).toBe(false)
    const before = calculate(b, data, 21)
    b.levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1879307775 })
    const after = calculate(b, data, 21)
    for (const school of [
      'Evocation',
      'Necromancy',
      'Transmutation',
      'Abjuration',
      'Conjuration',
      'Enchantment',
      'Illusion'
    ]) {
      const stat = school + ' DC'
      expect((after.totals.get(stat) ?? 0) - (before.totals.get(stat) ?? 0)).toBe(2)
    }
    expect(offers(b, 28, 'Destiny', 1879280961)).toBe(false)
    expect(offers(b, 31, 'Destiny', 1879280961)).toBe(true)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Creation bonus', id: 1879048477 })
    expect(offers(b, 31, 'Destiny', 1879280961)).toBe(false)
  })
  it('awards skill points per character level using trained class, race, and permanent Intelligence', () => {
    const b = build([warlock, warlock, warlock, warlock, warlock])
    b.abilities.Intelligence = 14
    expect(calculate(b, data, 1).skillPointBudget).toBe(20)
    expect(calculate(b, data, 2).skillPointBudget).toBe(5)
    b.raceId = 1879048434
    expect(calculate(b, data, 1).skillPointBudget).toBe(16)
    expect(calculate(b, data, 2).skillPointBudget).toBe(4)
    b.tomes.Intelligence = 3
    expect(calculate(b, data, 3).skillPointBudget).toBe(5)
    b.levels[3].decisions = [
      { kind: 'skill', id: 1879048601, points: 6 },
      { kind: 'ability', ability: 'Intelligence' }
    ]
    expect(calculate(b, data, 4)).toMatchObject({ skillPointBudget: 6, skillPointsRemaining: 0, issues: [] })
    b.abilities.Intelligence = 8
    b.tomes.Intelligence = 0
    b.levels[1].decisions = [{ kind: 'skill', id: 1879048601, points: 2 }]
    expect(calculate(b, data, 2)).toMatchObject({
      skillPointBudget: 1,
      skillPointsRemaining: 1,
      issues: [{ level: 2, index: 0, reason: 'Skill points available at level 2: 1.' }]
    })
    const iconic = build([fighter])
    iconic.iconicId = 1879183568
    iconic.raceId = 1879182630
    iconic.abilities.Intelligence = 14
    expect(calculate(iconic, data, 1).skillPointBudget).toBe(20)
  })
  it('uses the full class history for rank caps and the training class for skill prices', () => {
    const b = build([1879048305, fighter])
    const lock = data.skills.get(1879048608)
    const spellcraft = data.skills.get(1879048602)
    if (!lock || !spellcraft) throw Error('Missing skills')
    const s = calculate(b, data, 2)
    expect(skillTraining(s, lock, data)).toMatchObject({ cap: 5, gain: 0.5 })
    expect(skillTraining(s, spellcraft, data)).toMatchObject({ cap: 2.5, gain: 0.5 })
    expect(s.skillPointBudget).toBe(2)
  })
  it('earns four ordinary AP per planned heroic level and carries the remaining balance forward', () => {
    const b = build(Array<number>(20).fill(warlock))
    expect([1, 9, 10, 18, 19, 20].map((level) => calculate(b, data, level).pools['Ordinary AP'])).toEqual([
      4, 36, 40, 72, 76, 80
    ])
    b.levels[0].decisions = [
      rank(scholar, 31),
      rank(scholar, 1),
      rank(scholar, 1, 2),
      rank(scholar, 1, 3),
      rank(scholar, 5)
    ]
    b.racialAP = 4
    b.universalAP = 5
    const first = calculate(b, data, 1)
    expect(first.issues[0].reason).toBe('Costs 1 Ordinary AP. 0 available at level 1.')
    expect(first.pools).toMatchObject({ 'Ordinary AP': 0, 'Racial AP': 4, 'Universal AP': 5 })
    expect(calculate(b, data, 2).pools['Ordinary AP']).toBe(4)
    b.levels.push(...Array.from({ length: 11 }, () => newLevel()))
    expect(calculate(b, data, 19).pools['Destiny Points']).toBe(0)
    expect(calculate(b, data, 20).pools['Destiny Points']).toBe(4)
    expect(calculate(b, data, 21).pools).toMatchObject({ 'Ordinary AP': 76, 'Destiny Points': 8 })
    expect([29, 30, 31].map((level) => calculate(b, data, level).pools['Destiny Points'])).toEqual([40, 44, 48])
  })
  it('checks trap access at the purchased level, fractional caps, trained use and racial awards', () => {
    const b = build([1879048304, 1879301942])
    const disable = data.skills.get(1879048605)
    if (!disable) throw Error('Missing Disable Device')
    const sheet = (n: number) => calculate(b, data, n)
    expect(skillTraining(sheet(1), disable, data)).toBeUndefined()
    expect(sheet(1).skillPointBudget).toBe(24)
    expect(sheet(2).skillPointBudget).toBe(8)
    expect(offers(b, 2, 'Creation bonus', 1879049044)).toBe(false)
    expect(skillTraining(sheet(2), disable, data)).toMatchObject({ gain: 1, cap: 5, usable: false })
    b.levels.forEach((l) => l.decisions.push({ kind: 'skill', id: disable.id, points: 1 }))
    expect(sheet(2).issues[0].level).toBe(1)
    expect(skillTraining(sheet(2), disable, data)).toMatchObject({ ranks: 1, usable: true })
    const cross = build([wizard, wizard])
    cross.abilities.Intelligence = 14
    const jump = 1879048601
    cross.levels[1].decisions.push({ kind: 'skill', id: jump, points: 5 }, { kind: 'skill', id: jump, points: 1 })
    expect(calculate(cross, data).skills.get(jump)).toBe(2.5)
    expect(calculate(cross, data).issues[0].reason).toBe('Exceeds rank cap 2.5')
  })
  it('revalidates Shining Through against attained Warlock levels after an earlier edit', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build([...Array<number>(5).fill(warlock), ...Array<number>(7).fill(fighter)])
    const picks = b.levels[11].decisions
    const counts = new Map<number, number>()
    for (const loc of [31, 1, 1, 1, 2, 2, 2, 3, 3, 3, 5, 5, 5, 4, 6, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12, 12, 12, 23]) {
      const n = (counts.get(loc) ?? 0) + 1
      counts.set(loc, n)
      picks.push(rank(spirit, loc, n))
    }
    expect(calculate(b, data).issues).toEqual([])
    b.levels[4].classId = fighter
    const restored = parseBuild(JSON.stringify(b))
    expect(calculate(restored, data).issues[0]).toEqual({
      level: 12,
      index: picks.length - 1,
      reason: 'Requires Warlock 5. This build has Warlock 4 at level 12.'
    })
    expect(restored.levels[11].decisions).toEqual(picks)
  })
  it('requires the per-tree spend and character level for Draconic purchases', async () => {
    const tree = 1879263451
    data.trees.set(tree, await data.loadTree(tree))
    const b = epic()
    b.unlocks.push(tree)
    b.levels.push(...Array.from({ length: 10 }, () => newLevel()))
    b.levels[19].decisions.push({ kind: 'slotTree', tree })
    for (const [loc, level, spend] of [
      [11, 23, 10],
      [16, 26, 20],
      [21, 30, 30]
    ]) {
      const d = rank(tree, loc)
      const earlier = calculate(b, data, level - 1)
      earlier.spent.set(tree, spend)
      expect(rankPurchase(d, earlier, b, data)).toContain('character level')
      const s = calculate(b, data, level)
      s.spent.set(tree, spend - 1)
      expect(rankPurchase(d, s, b, data)).toContain('points already spent')
      s.spent.set(tree, spend)
      expect(rankPurchase(d, s, b, data)).toMatchObject({ tree: { id: tree } })
    }
  })
  it('limits visible trees by race, attained class, archetype and racial unlock rank', () => {
    const b = build([fighter, wizard])
    function available(level: number) {
      const s = calculate(b, data, level)
      return [...data.treeIndex.values()].filter((t) => !treeProblem(t, s, b, b.raceId ?? undefined, data))
    }
    expect(
      available(1)
        .filter((t) => t.kind === 'race')
        .map((t) => t.name)
    ).toEqual(['Human'])
    expect(available(1).filter((t) => t.kind === 'class')).toHaveLength(3)
    expect(available(1).some((t) => t.name === 'Pale Master (Wiz)')).toBe(false)
    expect(available(2).some((t) => t.name === 'Pale Master (Wiz)')).toBe(true)
    b.levels[0].classId = sorcerer
    expect(available(1).filter((t) => t.kind === 'class')).toHaveLength(5)
    b.levels[0].classId = 1879282230
    b.alignment = 'Lawful Good'
    expect(
      available(1)
        .filter((t) => t.kind === 'class')
        .map((t) => t.name)
    ).toContain('Sacred Fist (Pal)')
    b.raceId = 1879048434
    expect(
      available(1)
        .filter((t) => t.kind === 'race')
        .map((t) => t.name)
    ).toEqual(['Elf'])
    const gate = data.treeIndex.get(1879183296)
    if (!gate) throw Error('Missing racial Arcane Archer')
    const s = calculate(b, data, 1)
    s.ownedChoices.add(1879152322)
    expect(treeProblem(gate, s, b, b.raceId, data)).toBeUndefined()
  })

  it('limits Sorcerer and multiclass plans to three class trees and preserves older purchases', async () => {
    const fire = 1879167185,
      earth = 1879167187,
      water = 1879167192,
      air = 1879167193,
      knight = 1879198950
    for (const id of [fire, earth, water, air, knight]) data.trees.set(id, await data.loadTree(id))
    const b = build([sorcerer, fighter])
    expect(calculate(b, data).classTrees).toEqual([fire, earth, water])
    expect(rankPurchase(rank(knight, 31), calculate(b, data), b, data)).toContain('three class tree slots')
    b.classTrees = [knight, fire, earth]
    b.levels[0].decisions.push(rank(knight, 31), rank(fire, 31), rank(earth, 31))
    const restored = calculate(parseBuild(JSON.stringify(b)), data, 1)
    expect(restored.issues).toEqual([])
    expect(restored.classTrees).toEqual([knight, fire, earth])
    const waterTree = await data.loadTree(water)
    expect(treeProblem(waterTree, restored, b, b.raceId ?? undefined, data, fire)).toBeUndefined()
    expect(treeProblem(waterTree, restored, b, b.raceId ?? undefined, data, knight)).toContain('Conflicts')
    delete b.classTrees
    b.levels[1].decisions.push(rank(scholar, 31))
    b.levels[1].classId = warlock
    const legacy = calculate(parseBuild(JSON.stringify(b)), data, 2)
    expect(legacy.classTrees).toEqual([knight, fire, earth])
    expect(legacy.issues).toEqual([
      { level: 2, index: 0, reason: 'Select Tainted Scholar (Wlk) in one of the three class tree slots' }
    ])
    expect(legacy.spent.has(scholar)).toBe(false)
    for (const ids of [
      [fire, earth, air, knight],
      [fire, fire]
    ]) {
      expect(() => parseBuild(JSON.stringify({ ...b, classTrees: ids }))).toThrow()
    }
  })

  it('restricts alignments across the planned classes including iconics and archetypes', () => {
    const b = build([fighter, 1879075829])
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good', 'Lawful Neutral'])
    b.levels.push(newLevel(1879048303))
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good'])
    b.levels[0].classId = 1879048300
    expect(eligibleAlignments(b, data)).toEqual([])
    b.levels = [newLevel(1879282224)]
    expect(eligibleAlignments(b, data)).not.toContain('Lawful Neutral')
    b.iconicId = 1879183572
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good'])
  })

  it('allows three selected universal trees and preserves purchases when the selection changes', async () => {
    const b = build([fighter])
    const ids = [...data.treeIndex.values()].filter((t) => t.kind === 'universal').map((t) => t.id)
    b.universalTrees = ids.slice(0, 3)
    b.universalAP = 3
    const [first, second, third, fourth] = ids
    expect(() => parseBuild(JSON.stringify({ ...b, universalTrees: [first, second, third, fourth] }))).toThrow()
    for (const id of [first, second, third, fourth]) {
      data.trees.set(id, await data.loadTree(id))
      const pick = rank(id, 31)
      if (pick.kind !== 'rank') throw Error('Expected a rank')
      b.levels[0].decisions.push({ ...pick, pool: 'Universal AP' })
    }
    const s = calculate(b, data)
    expect([...s.spent.keys()]).toEqual([first, second, third])
    expect(s.issues).toHaveLength(1)
    expect(s.issues[0].index).toBe(3)
    b.universalTrees = [second, third, fourth]
    const replay = calculate(parseBuild(JSON.stringify(b)), data)
    expect([...replay.spent.keys()]).toEqual([second, third, fourth])
    expect(replay.issues[0].index).toBe(0)
    expect(b.levels[0].decisions).toHaveLength(4)
    delete b.universalTrees
    expect([...calculate(b, data).universalTrees]).toEqual([first, second, third])
  })
  it('records automatic feats at their grant levels and recalculates pact follow-ups after an earlier edit', () => {
    const b = build(Array<number>(8).fill(warlock))
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879212768 })
    const first = calculate(b, data, 1, false, true)
    expect(first.automatic.get(1879064182)).toEqual([1])
    expect(first.featOptions.get('General')?.some((f) => f.id === 1879064182)).toBe(false)
    expect(first.totals.get('Spell Points')).toBe(80)
    expect(calculate(b, data, 3).feats.has(1879212766)).toBe(false)
    const fourth = calculate(b, data, 4, false, true)
    expect(fourth.automatic.get(1879212766)).toEqual([4])
    expect(fourth.featOptions.has('Class')).toBe(false)
    expect(calculate(b, data, 8).automatic.get(1879212766)).toEqual([4, 8])
    expect(calculate(b, data, 5).automatic.get(1879213036)).toEqual([5])
    b.levels[0].decisions = []
    expect(calculate(b, data, 8).feats.has(1879212766)).toBe(false)
    const f = calculate(build([fighter]), data, 1, false, true)
    expect(f.automatic.has(1879048418)).toBe(true)
    expect([...f.featOptions.values()].flat().some((v) => v.id === 1879048386)).toBe(false)
  })

  it('applies post-heroic grants on their documented levels without increasing purchased ranks', () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(...Array.from({ length: 12 }, () => newLevel()))
    const epicSheet = calculate(b, data, 22)
    expect(epicSheet.automatic.get(1879206904)).toEqual([21, 22])
    expect(epicSheet.automatic.get(1879274152)).toEqual([22])
    expect(epicSheet.totals.get('Jump')).toBe(2)
    expect(epicSheet.skills.size).toBe(0)
    const legendary = calculate(b, data, 32)
    expect(legendary.automatic.get(1879281084)).toEqual([31, 32])
    expect(legendary.automatic.get(1879281083)).toEqual([32])
  })

  it('combines half ranks, the adjusted governing ability and skill bonuses without counting a tome twice', () => {
    const b = build([fighter, wizard])
    b.abilities.Strength = 14
    b.tomes.Strength = 2
    const jump = data.skills.get(1879048601)
    if (!jump) throw Error('Missing Jump')
    b.skillTomes[jump.id] = 2
    b.levels[0].decisions = [{ kind: 'feat', id: 1879052461, slot: 'General' }]
    b.levels[1].decisions = [{ kind: 'skill', id: jump.id, points: 1 }]
    expect(skillScore(calculate(b, data), jump)).toEqual({
      abilityModifier: 3,
      breakdown: [
        { name: 'Trained ranks', value: 0.5 },
        { name: 'Strength modifier', value: 3 },
        { name: 'Skill Focus: Jump', value: 3 },
        { name: 'Skill tome', value: 2 }
      ],
      total: 8.5
    })
  })

  it('applies consumed ability and skill tomes by level while keeping starting purchases and trained ranks separate', () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(newLevel(), newLevel())
    b.supremeTome = 6
    b.tomes.Intelligence = 8
    b.skillTomes[1879048601] = 5
    b.abilities.Dexterity = 11
    const first = calculate(b, data, 1, false, true)
    expect(first.featOptions.get('General')?.some((f) => f.name === 'Dodge')).toBe(false)
    expect(first.stats.Dexterity).toBe(13)
    expect(first.pointBuy.spent).toBe(3)
    for (const [level, bonus] of [
      [1, 2],
      [3, 3],
      [7, 4],
      [11, 5],
      [15, 6],
      [19, 7],
      [22, 8]
    ]) {
      const s = calculate(b, data, level)
      expect(s.stats.Intelligence).toBe(8 + bonus)
      expect(s.skillTomes.get(1879048601)).toBe(Math.min(5, bonus))
      expect(s.skills.has(1879048601)).toBe(false)
    }
    expect(calculate(b, data, 11).totals.get('Jump')).toBe(5)
  })
  it('prices a half rank by the training class, caps by class history, and uses attained progression rows', () => {
    const b = build([fighter, fighter, wizard, wizard, wizard])
    b.levels[2].decisions = [
      { kind: 'skill', id: 1879048601, points: 1 },
      { kind: 'skill', id: 1879048601, points: 12 },
      { kind: 'skill', id: 1879048601, points: 1 }
    ]
    const s = calculate(b, data)
    expect(s.skills.get(1879048601)).toBe(1)
    expect(s.skillPointsSpent.get(1879048601)).toBe(2)
    expect(calculate(b, data, 2).skillPointsSpent.size).toBe(0)
    expect(s.pending).toEqual([])
    expect(calculate(b, data, 5, true).skills.get(1879048601)).toBe(1)
    expect(s.issues).toEqual([{ level: 3, index: 1, reason: 'Exceeds rank cap 6' }])
    expect(s.classes.get(wizard)).toBe(3)
    expect(s.bab).toBe(3)
  })
  it('separates character and class prerequisites and keeps later valid choices after a class edit', () => {
    const druid = 1879141083
    const b = build([...Array<number>(5).fill(druid), ...Array<number>(7).fill(fighter)])
    const alpha: Decision = { kind: 'feat', slot: 'General', id: 1879180612 }
    for (const index of [5, 11]) {
      b.levels[index].decisions.push(alpha)
    }
    expect(calculate(b, data).issues).toEqual([{ level: 6, index: 0, reason: 'Requires character level 12' }])
    b.levels[0].classId = fighter
    expect(calculate(b, data).issues.at(-1)).toEqual({
      level: 12,
      index: 0,
      reason: 'Requires Druid 5. This build has Druid 4 at level 12.'
    })
    expect(b.levels[11].decisions).toEqual([alpha])
  })
  it('offers identifiable, qualified feats in open slots and removes one-time choices across slots', () => {
    const b = build([fighter, fighter, fighter])
    const choices = (n: number) => calculate(b, data, n, false, true).featOptions
    const ids = (slot: 'General' | 'Class' | 'Creation bonus') =>
      choices(1)
        .get(slot)
        ?.map((f) => f.id) ?? []
    expect(ids('General')).not.toContain(1879049044)
    b.abilities.Dexterity = 13
    expect(ids('General')).toContain(1879049044)
    expect(ids('General')).not.toContain(1879049040)
    expect(
      choices(1)
        .get('General')
        ?.filter((f) => f.name === 'Athletic')
        .map((f) => f.id)
    ).toEqual([1879060297])
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049044 })
    expect(choices(1).has('General')).toBe(false)
    expect(ids('Class')).not.toContain(1879049044)
    expect(ids('Class')).toContain(1879049040)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879049044 })
    expect(calculate(b, data).issues.at(-1)?.reason).toBe('Maximum acquisitions reached')
    expect(choices(2).has('General')).toBe(false)
    expect(
      choices(3)
        .get('General')
        ?.some((f) => f.id === 1879049040)
    ).toBe(true)
  })
  it('keeps level 20 skill ranks and blocks skill purchases on epic and legendary levels', () => {
    const b = build(Array<number>(20).fill(fighter))
    const point: Decision = { kind: 'skill', id: 1879048601, points: 1 }
    b.levels[19].decisions.push(point)
    b.levels.push(...Array.from({ length: 16 }, () => newLevel()))
    b.levels[20].decisions.push(point)
    b.levels[35].decisions.push(point)
    const before = calculate(b, data, 20)
    const end = calculate(b, data)
    expect(before.skills.size).toBe(1)
    expect(end.skills).toEqual(before.skills)
    expect(end.issues.map((v) => [v.level, v.reason])).toEqual([
      [21, 'Skill training ends at level 20'],
      [36, 'Skill training ends at level 20']
    ])
    b.levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1879144637 })
    const epicLevel = calculate(b, data, 21, false, true)
    expect(epicLevel.feats.get(1879144637)).toBe(1)
    expect(epicLevel.featOptions.has('General')).toBe(false)
    expect(epicLevel.featOptions.has('Epic')).toBe(false)
    expect(calculate(b, data, 22, false, true).featOptions.has('Destiny')).toBe(true)
  })
  it('learns Resist Energy once and exposes every element even in a save with an old cast-time choice', () => {
    const b = build([wizard, wizard, wizard])
    const book = data.books.get(data.classes.get(wizard)?.spellcasting?.spellbookFile ?? '')
    const ref = book?.spellsByLevel[2]?.find((cast) => cast.spellId === 1879072299)
    if (!ref) throw Error('Missing Wizard Resist Energy')
    const cast = resolveCasting(data, ref)
    const option = cast?.castingChoices?.[0]
    if (!option) throw Error('Missing Resist Energy options')
    b.levels[2].decisions.push({ kind: 'spell', ...ref, option }, { kind: 'spell', ...ref })
    const sheet = calculate(parseBuild(JSON.stringify(b)), data, 3)
    expect(sheet.learned).toEqual([{ ...ref, classId: wizard, spellLevel: 2 }])
    expect(sheet.issues).toEqual([{ level: 3, index: 1, reason: 'Casting already learned' }])
    expect(castingChoiceNames(data, resolveCasting(data, sheet.learned[0]))).toEqual(
      ['Acid', 'Cold', 'Electricity', 'Fire', 'Sonic'].map((element) => 'Resist Energy: ' + element)
    )
  })
  it('resolves both Fireball castings through their respective spellbooks', () => {
    const casts = [wizard, sorcerer].map((id, i) => {
      const b = build(Array<number>(5 + i).fill(id))
      const book = data.books.get(data.classes.get(id)?.spellcasting?.spellbookFile ?? '')
      const ref = book?.spellsByLevel['3'].find((v) => data.spells.get(v.spellId)?.name === 'Fireball')
      if (!ref) throw Error('Missing Fireball')
      const l = b.levels[b.levels.length - 1]
      l.decisions.push({ kind: 'spell', ...ref })
      const s = calculate(b, data)
      expect(s.issues).toEqual([])
      expect(s.learned[0].castingId).toBe(ref.castingId)
      return resolveCasting(data, ref)
    })
    expect(casts.map((c) => c?.castingId)).toEqual([1879048205, 1879048202])
    expect(casts.map((c) => c?.cooldownSeconds)).toEqual([3.5, 2])
  })
  it('unlocks a rank only when the selected level meets every purchase prerequisite', () => {
    const b = build([warlock, warlock])
    const chain = rank(scholar, 7)
    const availability = (level: number) => rankPurchase(chain, calculate(b, data, level), b, data)
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3)]
    expect(availability(2)).toContain('5 points already spent')
    b.levels[1].decisions.push(rank(scholar, 5))
    b.levels[1].classId = fighter
    expect(availability(2)).toBe('Requires Warlock 2. This build has Warlock 1 at level 2.')
    b.levels[1].classId = warlock
    expect(availability(2)).toMatchObject({ cost: 2 })
    b.levels[1].decisions.push(chain)
    expect(availability(2)).toContain('previous rank')
    b.levels[1].decisions.shift()
    expect(availability(2)).toContain('5 points already spent')
  })
  it('requires matching upstream ranks for the confirmed Spiritual Bastion link', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build(Array<number>(5).fill(warlock))
    const purchases = b.levels[4].decisions
    const buy = (loc: number, n = 1) => rank(spirit, loc, n)
    purchases.push(buy(31), buy(1), buy(1, 2), buy(1, 3), buy(3), buy(3, 2), buy(3, 3), buy(5), buy(5, 2), buy(5, 3))
    const check = (loc: number, n: number) => rankPurchase(buy(loc, n), calculate(b, data), b, data)
    expect(check(7, 1)).toBe('Spiritual Bastion rank 1 requires Spiritual Defense rank 1.')
    for (const n of [1, 2, 3]) {
      purchases.push(buy(2, n))
      expect(check(7, n)).toMatchObject({ cost: 1 })
      purchases.push(buy(7, n))
      if (n < 3)
        expect(check(7, n + 1)).toBe(
          'Spiritual Bastion rank ' + String(n + 1) + ' requires Spiritual Defense rank ' + String(n + 1) + '.'
        )
      expect(check(12, n)).toMatchObject({ cost: 1 })
      purchases.push(buy(12, n))
      if (n < 3) expect(check(12, n + 1)).toMatchObject({ cost: 1 })
    }
    // The same row's unlinked Power of Enlightenment can advance independently.
    const independent = build([warlock, warlock, warlock])
    independent.levels[2].decisions = [buy(31), buy(1), buy(1, 2), buy(1, 3), buy(2), buy(8), buy(8, 2), buy(8, 3)]
    expect(calculate(independent, data).issues).toEqual([])
    const before = calculate(b, data)
    expect(before.issues).toEqual([])
    const next = parseBuild(JSON.stringify(b))
    next.levels[4].decisions = purchases.filter((d) => d.kind !== 'rank' || d.location !== 2 || d.rank !== 3)
    expect(removalBlocker(next, b, before, data)).toMatchObject({
      level: 5,
      decision: buy(7, 3),
      reason: 'Spiritual Bastion rank 3 requires Spiritual Defense rank 3.'
    })
  })
  it('keeps invalid saved Bastion ranks for repair without spending their AP or counting their effects', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build([warlock, warlock, warlock])
    const buy = (location: number, n = 1) => rank(spirit, location, n)
    b.levels[0].decisions = [buy(31), buy(1), buy(1, 2), buy(1, 3)]
    b.levels[1].decisions = [buy(2)]
    b.levels[2].decisions = [buy(7)]
    const valid = calculate(b, data, 3)
    b.levels.push(newLevel(warlock))
    b.levels[2].decisions.push(buy(7, 2), buy(7, 3))
    b.levels[3].decisions = [buy(2, 2), buy(2, 3)]
    const saved = parseBuild(JSON.stringify(b))
    const beforeReplay = JSON.stringify(saved)
    const sheet = calculate(saved, data)
    expect(sheet.issues).toEqual(
      [2, 3].map((n) => ({
        level: 3,
        index: n - 1,
        reason: 'Spiritual Bastion rank ' + String(n) + ' requires Spiritual Defense rank ' + String(n) + '.'
      }))
    )
    expect(JSON.stringify(saved)).toBe(beforeReplay)
    expect(sheet.ranks.get(String(spirit) + '/7')?.rank).toBe(1)
    expect(sheet.ownedChoices.has(buy(7, 2).choice)).toBe(false)
    expect(calculate(saved, data, 3).spent).toEqual(valid.spent)
    saved.levels[1].decisions.push(...saved.levels[3].decisions.splice(0))
    expect(calculate(saved, data).issues).toEqual([])
    expect(calculate(saved, data).ranks.get(String(spirit) + '/7')?.rank).toBe(3)
  })
  it('does not impose an unverified matching-rank rule on another multi-rank arrow', async () => {
    const eater = 1879212776
    data.trees.set(eater, await data.loadTree(eater))
    const b = build([warlock, warlock])
    const buy = (location: number, n = 1) => rank(eater, location, n)
    b.levels[0].decisions = [buy(31), buy(2), buy(2, 2), buy(2, 3)]
    b.levels[1].decisions = [buy(5), buy(10), buy(10, 2), buy(10, 3)]
    expect(calculate(b, data).issues).toEqual([])
  })
  it('allows all three Toxin Affinity ranks from the single Venomed Blades rank', async () => {
    const assassin = 1879146378,
      rogue = 1879048305
    data.trees.set(assassin, await data.loadTree(assassin))
    const b = build([rogue, rogue])
    const buy = (location: number, n = 1) => rank(assassin, location, n)
    b.levels[0].decisions = [buy(31), buy(2), buy(5), buy(5, 2)]
    b.levels[1].decisions = [buy(5, 3), buy(7), buy(7, 2), buy(7, 3)]
    const sheet = calculate(b, data)
    expect(sheet.issues).toEqual([])
    expect(sheet.ranks.get(String(assassin) + '/7')?.rank).toBe(3)
  })
  it('reserves class Tier 5 on the first valid purchase and releases it after the last refund', async () => {
    const spirit = 1879212775,
      eater = 1879212776
    for (const id of [spirit, eater]) data.trees.set(id, await data.loadTree(id))
    const b = build(Array<number>(20).fill(warlock))
    const prepare = (tree: number, locations: number[]) => {
      const ranks = new Map<number, number>()
      for (const location of locations) {
        const n = (ranks.get(location) ?? 0) + 1
        b.levels[18].decisions.push(rank(tree, location, n))
        ranks.set(location, n)
      }
    }
    prepare(spirit, [31, 1, 1, 1, 2, 2, 2, 3, 3, 3, 5, 5, 5, 4, 6, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12, 12, 12])
    prepare(scholar, [31, 1, 1, 1, 2, 2, 2, 3, 4, 5, 5, 5, 6, 7, 8, 9, 10, 10, 10, 11, 13, 14, 32])
    const check = (tree: number, location: number) => rankPurchase(rank(tree, location), calculate(b, data), b, data)
    expect(calculate(b, data).issues).toEqual([])
    expect(check(spirit, 22)).toMatchObject({ cost: 1 })
    expect(check(scholar, 21)).toMatchObject({ cost: 1 })
    const picks = b.levels[19].decisions
    picks.push(rank(spirit, 22), rank(spirit, 25))
    expect(check(scholar, 31)).toContain('previous rank')
    expect(check(eater, 31)).toMatchObject({ cost: 1 })
    const blocked = 'Remove all Tier 5 ranks from Enlightened Spirit (Wlk) to train Tier 5 in another enhancement tree'
    expect(check(eater, 21)).toBe(blocked)
    picks.push(rank(scholar, 21))
    const restored = calculate(parseBuild(JSON.stringify(b)), data)
    expect(restored.issues).toEqual([{ level: 20, index: 2, reason: blocked }])
    expect(restored.ranks.has(String(scholar) + '/21')).toBe(false)
    picks.pop()
    picks.pop()
    expect(check(scholar, 21)).toBe(blocked)
    picks.pop()
    expect(check(scholar, 21)).toMatchObject({ cost: 1 })
  })
  it('keeps the heroic capstone gate independent of Tier 5 and checks Heretical Lore against its preceding core', async () => {
    const spirit = 1879212775
    const b = build(Array<number>(20).fill(warlock))
    const s = calculate(b, data)
    const capstone = rank(scholar, 36)
    const check = () => rankPurchase(capstone, s, b, data)
    const spiritTree = await data.loadTree(spirit)
    s.tierFive.heroic = spiritTree
    expect(check()).toContain('40 points')
    s.spent.set(scholar, 40)
    expect(check()).toContain('rank 1')
    s.ranks.set(String(scholar) + '/35', rank(scholar, 35))
    s.classes.set(warlock, 19)
    expect(check()).toContain('Requires Warlock 20')
    s.classes.set(warlock, 20)
    expect(check()).toMatchObject({ capstone: true })
    s.capstone = spiritTree
    expect(check()).toContain('capstone in Enlightened Spirit')
  })
  it('blocks each published whole-tree exclusion even with only the first core bought', async () => {
    for (const [first, second] of [
      [1879149573, 1879183296],
      [1879198950, 1879198951],
      [1879167206, 1879182618],
      [1879167185, 1879167192],
      [1879167193, 1879167187]
    ]) {
      const tree = await data.loadTree(second)
      const b = build(tree.classIds?.slice(0, 1) ?? [fighter])
      b.unlocks.push(tree.id)
      const s = calculate(b, data)
      for (const id of tree.unlockedByRankIds ?? []) s.ownedChoices.add(id)
      s.spent.set(first, 1)
      expect(treeProblem(tree, s, b, tree.raceIds?.[0] ?? b.raceId ?? undefined, data)).toBe(
        'Conflicts with ' + (data.treeIndex.get(first)?.name ?? String(first))
      )
    }
  })
  it('protects trained ranks across levels and ignores unrelated pre-existing issues on removal', () => {
    const b = build([warlock, warlock])
    const power = rank(scholar, 1)
    const focus = rank(scholar, 5)
    const chain = rank(scholar, 7)
    b.levels[0].decisions = [rank(scholar, 31), power, rank(scholar, 1, 2), rank(scholar, 1, 3)]
    b.levels[1].decisions = [focus, chain, { kind: 'toggle', id: 1, active: true }]
    function without(target: Decision) {
      return { ...b, levels: b.levels.map((l) => ({ ...l, decisions: l.decisions.filter((d) => d !== target) })) }
    }
    const before = calculate(b, data)
    expect(removalBlocker(without(power), b, before, data)).toMatchObject({
      level: 1,
      decision: b.levels[0].decisions[2]
    })
    expect(removalBlocker(without(focus), b, before, data)).toMatchObject({
      level: 2,
      decision: chain,
      reason: 'Requires 5 points already spent in Tainted Scholar (Wlk)'
    })
    expect(removalBlocker(without(chain), b, before, data)).toBeUndefined()
    b.levels[1].decisions.splice(1, 1)
    const next = without(focus)
    expect(removalBlocker(next, b, calculate(b, data), data)).toBeUndefined()
    expect(calculate(next, data).spent.get(scholar)).toBe(4)
  })
  it('switches trained blast shapes and essences independently across levels and saved builds', () => {
    const b = build([warlock, warlock, warlock, warlock])
    const focus = 1879212036,
      chain = rank(scholar, 7),
      utterdark = rank(scholar, 6),
      faltering = rank(scholar, 11)
    const on = (id: number): Decision => ({ kind: 'toggle', id, active: true })
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3), on(focus)]
    b.levels[1].decisions = [rank(scholar, 5), chain, on(chain.choice)]
    b.levels[2].decisions = [utterdark, rank(scholar, 5, 2), faltering, on(utterdark.choice)]
    const before = calculate(b, data, 3)
    expect(before.issues).toEqual([])
    expect(before.active).toEqual(new Set([chain.choice, utterdark.choice]))
    expect(before.activeChanges.get('Eldritch Blast: Pact Dice')).toBe(-1)
    b.levels[3].decisions = [on(focus), on(faltering.choice), { kind: 'toggle', id: chain.choice, active: false }]
    const restored = calculate(parseBuild(JSON.stringify(b)), data, 4)
    expect(restored.issues).toEqual([])
    expect(restored.active).toEqual(new Set([focus, faltering.choice]))
    expect(restored.activeChanges.get('Eldritch Blast: Pact Dice')).toBeUndefined()
    b.levels[3].decisions.push({ kind: 'toggle', id: focus, active: false })
    expect(calculate(b, data, 4).active).toEqual(new Set([faltering.choice]))
  })

  it('preserves compatible past-life spheres and handles cross-class stance conflicts in both directions', async () => {
    const b = build([warlock])
    b.pastLives = [1879198527, 1879198556, 1879198559]
    for (const id of b.pastLives) b.levels[0].decisions.push({ kind: 'toggle', id, active: true })
    expect(calculate(b, data).active).toEqual(new Set([1879198556, 1879198559]))
    const choices = new Map<number, Feature>(data.feats)
    const trees = [
      scholar,
      1879212776,
      1879212775,
      1879284688,
      1879297069,
      1879149573,
      1879198951,
      1879198950,
      1879255842,
      1879255843,
      1879152193,
      1879167198
    ]
    for (const record of await Promise.all(trees.map((id) => data.loadTree(id)))) {
      for (const node of record.nodes) {
        for (const f of node.ranks.flatMap((option) => option.choices)) choices.set(f.id, f)
      }
    }
    const feature = (id: number) => {
      const f = choices.get(id)
      if (!f) throw Error('Missing published stance ' + String(id))
      return f
    }
    for (const id of [1879212036, 1879284855, 1879212847, 1879213190, 1879213145, 1879213091])
      expect(stanceFamily(feature(id))).toBe('Eldritch Blast Shape')
    for (const id of [1879297280, 1879213072, 1879213101, 1879213137])
      expect(stanceFamily(feature(id))).toBe('Eldritch Essence Stance')
    for (const [a, other, conflict] of [
      [1879213358, 1879147745, true],
      [1879147745, 1879149537, false],
      [1879149537, 1879149538, true],
      [1879250135, 1879212847, true],
      [1879250233, 1879060196, true],
      [1879212036, 1879060196, false],
      [1879212768, 1879242470, true],
      [1879212768, 1879212036, false],
      [1879146614, 1879146589, true],
      [1879146614, 1879284489, false],
      [1879256212, 1879256168, true],
      [1879150011, 1879180352, true],
      [1879291179, 1879291177, true],
      [1879049037, 1879061784, true]
    ] as const) {
      const first = feature(a),
        second = feature(other)
      expect(stancesConflict(first, second), first.name + ' with ' + second.name).toBe(conflict)
      expect(stancesConflict(second, first), second.name + ' with ' + first.name).toBe(conflict)
    }
  })

  it('checks Chain before spending and only applies its Pact Die adjustment while active', () => {
    const b = build([warlock, warlock])
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3)]
    const chain = rank(scholar, 7)
    b.levels[1].decisions = [rank(scholar, 5), chain]
    let s = calculate(b, data)
    expect(s.issues).toEqual([])
    expect(s.spent.get(scholar)).toBe(7)
    expect(
      (s.totals.get('Spell Points') ?? 0) - (calculate(build([warlock, warlock]), data).totals.get('Spell Points') ?? 0)
    ).toBe(90)
    expect(s.totals.get('Eldritch Blast: Pact Dice')).toBe(1)
    b.levels[1].decisions.push({ kind: 'toggle', id: 1879213145, active: true })
    s = calculate(b, data)
    expect(s.activeChanges.get('Eldritch Blast: Pact Dice')).toBe(-1)
    expect(s.totals.get('Eldritch Blast: Pact Dice')).toBe(0)
    b.levels[1].classId = fighter
    expect(calculate(b, data).issues[0]).toMatchObject({
      level: 2,
      reason: 'Requires Warlock 2. This build has Warlock 1 at level 2.'
    })
    b.levels[1].classId = warlock
    b.levels[0].decisions.pop()
    expect(calculate(b, data).issues[0].reason).toContain('5 points already spent')
  })
  function epic() {
    const b = build(Array<number>(20).fill(warlock))
    b.unlocks = [magus, angel, 1879263441, 1879263442]
    b.inherentFate = 29
    b.destinyTomes = 3
    b.pastLives = [...data.feats.values()]
      .filter((f) => f.category === 'Epic Past Lives' && f.id !== 1879201601)
      .slice(0, 4)
      .flatMap((f) => [f.id, f.id, f.id])
    return b
  }
  it('attributes enhancement castings and description-only SLAs to the purchased tree', async () => {
    const archmage = 1879155459
    data.trees.set(archmage, await data.loadTree(archmage))
    const b = build([wizard, wizard, wizard])
    b.levels[0].decisions.push(rank(archmage, 31, 1, 6), rank(archmage, 1), rank(archmage, 2))
    b.levels[1].decisions.push(rank(archmage, 4))
    b.levels[2].decisions.push(rank(archmage, 32, 1, 6))
    const s = calculate(b, data, 3, true)
    expect(s.issues).toEqual([])
    expect(s.granted.get(1879048959)).toMatchObject([
      { origin: { tree: { id: archmage }, choice: { name: 'Abjuration I: Shield' } } }
    ])
    expect(s.descriptionSLAs.get(1879155068)).toMatchObject({
      tree: { id: archmage },
      choice: { name: 'Abjuration II: Resist Energy' }
    })
    b.levels[2].decisions.pop()
    expect(calculate(b, data).descriptionSLAs.size).toBe(0)
  })
  it('keeps a purchased Shadowdancer spell separate from a trained Dimension Door when replaying a build', async () => {
    const shadow = 1879263441
    data.trees.set(shadow, await data.loadTree(shadow))
    const b = epic()
    b.levels[9].decisions.push({ kind: 'spell', spellId: 1879072302, castingId: 1879212504 })
    b.levels.push(newLevel(), newLevel(), newLevel())
    b.levels[22].decisions.push(
      { kind: 'slotTree', tree: shadow },
      ...[31, 1, 2, 3, 4, 32].map((loc) => rank(shadow, loc))
    )
    const replay = () => calculate(parseBuild(JSON.stringify(b)), data, 23, true)
    const sheet = replay()
    expect(sheet.issues).toEqual([])
    expect(sheet.learned).toContainEqual({
      classId: warlock,
      spellId: 1879072302,
      castingId: 1879212504,
      spellLevel: 3
    })
    expect(sheet.granted.get(1879162540)).toMatchObject([
      {
        spellId: 1879162540,
        origin: {
          tree: { name: 'Shadowdancer' },
          choice: { name: 'Step through Shadow' }
        }
      }
    ])
    b.levels[22].decisions.pop()
    const refunded = replay()
    expect(refunded.granted.has(1879162540)).toBe(false)
    expect(refunded.learned).toEqual(sheet.learned)
  })
  it('exports the complete level plan, purchased ranks, spends and consumed tomes in both share formats', () => {
    const b = epic()
    b.name = 'Mira [b] ** @everyone'
    b.abilities.Charisma = 18
    const skill = [...data.skills.values()].find((s) => s.name === 'Spellcraft')
    if (!skill) throw Error('Missing Spellcraft')
    b.skillTomes[skill.id] = 2
    b.levels[0].decisions.push(rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), {
      kind: 'skill',
      id: skill.id,
      points: 2
    })
    b.levels[3].decisions.push({ kind: 'ability', ability: 'Charisma' })
    b.levels[19].decisions.push({ kind: 'slotTree', tree: magus }, rank(magus, 31), rank(magus, 5))
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5, 2), rank(magus, 5, 3)] })
    const sheet = calculate(b, data)
    expect(sheet.issues).toEqual([])
    const { discord, forum, messages } = characterExport(b, data, sheet)
    for (const report of [discord, forum]) {
      for (const text of [
        'Level 1 · Warlock',
        'Level 21',
        'Enhancements',
        'Epic destinies',
        '3 AP',
        '2/3',
        '3/3',
        'Skill points · Spellcraft 2',
        'Spellcraft · 2 points · 2 ranks',
        'Charisma · start 18 · 16 points · +1 at L4',
        'Spellcraft +2',
        'Destiny Tome · 3 points'
      ])
        expect(report).toContain(text)
      expect(report).not.toContain('Level 22')
    }
    expect(forum).toContain('&#91;b&#93;')
    expect(forum).toContain('[list]')
    expect(discord).not.toContain('@everyone')
    expect(discord).toContain('## Level plan')
    expect(messages.every((message) => message.length <= 2000)).toBe(true)
    const empty = newBuild()
    expect(characterExport(empty, data, calculate(empty, data)).discord).not.toContain('## Tomes')
  })
  it('keeps slotted trees first in older four-unlock builds and retains their Fate Points when editing', () => {
    const b = epic()
    const fourth = b.unlocks[3]
    b.levels[19].decisions = [{ kind: 'slotTree', tree: fourth }]
    const before = calculate(b, data)
    const selected = plannedDestinies(b, data, before.slotted)
    expect(selected).toEqual([fourth, magus, angel])
    const restored = parseBuild(
      JSON.stringify({ ...b, unlockedDestinyCount: destinyUnlockCount(b, data), unlocks: selected.slice(0, 2) })
    )
    expect(plannedDestinies(restored, data, before.slotted)).toHaveLength(2)
    expect(calculate(restored, data).fate).toBe(before.fate)
  })
  it('ranks published destiny bonuses from the planned classes and valid heroic choices', async () => {
    const trees = await Promise.all(
      [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny').map((t) => data.loadTree(t.id))
    )
    const recommend = (b: Build) => recommendDestinies(b, calculate(b, data), data, trees)
    expect(recommend(newBuild())).toEqual([])
    const rogue = build([1879048305])
    const roguePicks = recommend(rogue)
    expect(roguePicks).toHaveLength(3)
    expect(roguePicks[0].name).toBe('Shadowdancer')
    expect(roguePicks[0].reason).toContain('Rogue')
    const bard = build([1879048300])
    expect(recommend(bard)[0].name).toBe('Fatesinger')
    const b = build([warlock])
    b.levels[0].decisions = [rank(scholar, 31)]
    const coreOnly = recommend(b)
    b.levels[0].decisions.push(rank(scholar, 1))
    const trained = recommend(b)
    expect(
      trained.some((pick) => pick.reason?.includes('Tainted Spellcasting') || pick.reason?.includes('Planar Power'))
    ).toBe(true)
    expect(trained[0].score).toBeGreaterThan(coreOnly[0].score)
    b.levels[0].decisions = [rank(scholar, 1, 3)]
    expect(recommend(b)).toEqual(recommend(build([warlock])))
  })
  it('combines 45 Fate, one feat point and three tome points and enforces slot and mantle limits', () => {
    const b = epic(),
      l = b.levels[19]
    l.decisions = b.unlocks.map((tree) => ({ kind: 'slotTree', tree }))
    l.decisions.push(rank(magus, 31), rank(magus, 4), rank(angel, 31), rank(angel, 3))
    for (const tree of [magus, angel]) {
      const pick = l.decisions.find((d) => d.kind === 'rank' && d.tree === tree && d.location < 30)
      if (pick?.kind === 'rank') l.decisions.push({ kind: 'toggle', id: pick.choice, active: true })
    }
    const s = calculate(parseBuild(JSON.stringify(b)), data, 20)
    expect(s.fate).toBe(45)
    expect(s.permanent).toBe(19)
    expect(s.slotted.size).toBe(3)
    expect(s.active.size).toBe(1)
    expect(s.issues.map((v) => v.reason)).toEqual([
      'Maximum 3 slotted destinies',
      'Deactivate the current mantle first'
    ])
    const early = calculate(b, data, 19)
    expect(early.permanent).toBe(0)
  })
  it('refunds a swapped destiny across levels including its active mantle and preserves Fate and slot order', () => {
    const b = epic()
    const mantle = rank(magus, 4)
    b.levels[19].decisions.push(
      { kind: 'slotTree', tree: magus },
      rank(magus, 31),
      mantle,
      { kind: 'toggle', id: mantle.choice, active: true },
      { kind: 'slotTree', tree: angel },
      rank(angel, 31)
    )
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5)] })
    const before = calculate(b, data)
    expect(before.issues).toEqual([])
    expect(before.active.has(mantle.choice)).toBe(true)
    const next = refundTree(b, magus, data, {
      destinySlots: [null, angel, 1879263441],
      unlocks: [angel, 1879263441],
      unlockedDestinyCount: destinyUnlockCount(b, data)
    })
    const saved = parseBuild(JSON.stringify(next))
    const after = calculate(saved, data, b.levels.length)
    expect(saved.destinySlots).toEqual([null, angel, 1879263441])
    expect(after.issues).toEqual([])
    expect(after.fate).toBe(before.fate)
    expect(after.active.has(mantle.choice)).toBe(false)
    expect([...after.slotted]).toEqual([angel])
    expect(after.pools['Destiny Points'] - before.pools['Destiny Points']).toBe(before.spent.get(magus))
    expect(b.levels[20].decisions).toHaveLength(1)
  })
  it('preserves a multiselector branch and flags its dependent rank after an earlier edit', () => {
    const b = epic()
    b.levels[19].decisions = [{ kind: 'slotTree', tree: magus }, rank(magus, 31), rank(magus, 5)]
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5, 2), rank(magus, 5, 3)] })
    const saved = parseBuild(JSON.stringify(b)),
      s = calculate(saved, data)
    expect(s.issues).toEqual([])
    expect(s.totals.get('Will Save')).toBe(6)
    expect(s.ranks.get(String(magus) + '/5')?.rank).toBe(3)
    saved.levels[19].decisions[2] = rank(magus, 5, 1, 1)
    const replay = calculate(saved, data)
    expect(replay.issues[0]).toMatchObject({ level: 21, index: 0 })
    expect(replay.issues[0].reason).toBe('Requires Impregnable Mind (rank 1)')
    expect(replay.ranks.get(String(magus) + '/5')?.rank).toBe(1)
  })
})
