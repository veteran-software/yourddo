import type { Catalog, Change, Tree } from './catalog'
import type { Build } from './model'
import type { Sheet } from './sheet'

// Baseline playstyles for a class with few planned choices. Actual build choices carry more weight.
const stat = {
  rage: 268444302,
  strikethrough: 268484587,
  melee: 268476309,
  music: 268444214,
  sonic: 268463311,
  positive: 268463328,
  light: 268463309,
  shieldBash: 268458431,
  tactics: 268446470,
  doublestrike: 268455859,
  ranged: 268476311,
  doubleshot: 268469650,
  sneak: 268459312,
  assassinate: 268458038,
  dodge: 268460691,
  fire: 268463323,
  cold: 268463321,
  electric: 268463326,
  penetration: 268447171,
  necromancy: 268447586,
  runeArm: 268480201,
  repair: 268463329,
  force: 268463325,
  acid: 268463320,
  transmutation: 268447591,
  physicalResistance: 268464834
}
const classFocus = new Map<number, number[]>([
  [1879048299, [stat.rage, stat.strikethrough, stat.melee]], // Barbarian
  [1879048300, [stat.music, stat.sonic, stat.positive]], // Bard
  [1879048301, [stat.positive, stat.light, stat.fire]], // Cleric
  [1879048302, [stat.tactics, stat.melee, stat.doublestrike]], // Fighter
  [1879048303, [stat.shieldBash, stat.physicalResistance, stat.melee]], // Paladin
  [1879048304, [stat.doubleshot, stat.ranged, stat.doublestrike]], // Ranger
  [1879048305, [stat.sneak, stat.assassinate, stat.dodge]], // Rogue
  [1879048203, [stat.fire, stat.cold, stat.electric]], // Sorcerer
  [1879048206, [stat.penetration, stat.necromancy, stat.force]], // Wizard
  [1879075829, [stat.tactics, stat.dodge, stat.doublestrike]], // Monk
  [1879098830, [stat.light, stat.positive, stat.fire]], // Favored Soul
  [1879132366, [stat.runeArm, stat.repair, stat.ranged]], // Artificer
  [1879141083, [stat.positive, stat.cold, stat.fire]], // Druid
  [1879098842, [stat.force, stat.penetration, stat.fire]], // Warlock
  [1879255806, [stat.transmutation, stat.acid, stat.fire]] // Alchemist
])

function supported(change: Change) {
  return (
    change.operation === 'Add' &&
    typeof change.value === 'number' &&
    change.value > 0 &&
    !change.unitNeedsReview &&
    !change.valueFrom &&
    !change.whileWearing &&
    !change.weaponGroup
  )
}

interface Signal {
  weight: number
  source: string
  strongest: number
  treeCount: number
}

export function recommendDestinies(build: Build, sheet: Sheet, data: Catalog, trees: Tree[]) {
  const focus = new Map<number, Signal>()
  function add(id: number, weight: number, source: string) {
    const prior = focus.get(id)
    focus.set(id, {
      treeCount: 0,
      weight: (prior?.weight ?? 0) + weight,
      source: prior && prior.strongest >= weight ? prior.source : source,
      strongest: Math.max(prior?.strongest ?? 0, weight)
    })
  }
  const levels = [...sheet.classes.values()].reduce((sum, count) => sum + count, 0)
  for (const [id, count] of sheet.classes) {
    const cls = data.classes.get(id)
    if (cls)
      classFocus.get(cls.baseClassId ?? id)?.forEach((statId, i) => {
        add(statId, ((3 - i) * count) / levels, cls.name)
      })
  }
  for (const [i, level] of build.levels.entries()) {
    level.decisions.forEach((d, index) => {
      if (d.kind !== 'feat' && !(d.kind === 'rank' && data.treeIndex.get(d.tree)?.kind !== 'epic-destiny')) return
      if (sheet.issues.some((issue) => issue.level === i + 1 && issue.index === index)) return
      const feature = sheet.sources.get(d.kind === 'feat' ? d.id : d.choice)?.feature
      if (!feature) return
      const ids = new Set(feature.statChanges?.filter(supported).map((change) => change.statId))
      for (const id of ids) if (id !== undefined) add(id, 4, feature.name)
    })
  }
  const profiles = trees.map((tree) => {
    const matches = new Map<number, { label: string; core: boolean; signal: Signal }>()
    for (const node of tree.nodes) {
      const choices = node.ranks.flatMap((rank) => rank.choices)
      for (const choice of choices) {
        for (const change of choice.statChanges ?? []) {
          if (change.statId === undefined || !change.displayName || !supported(change)) continue
          const signal = focus.get(change.statId)
          if (!signal) continue
          if (!matches.has(change.statId) || node.tier === 0) {
            matches.set(change.statId, { label: change.displayName, core: node.tier === 0, signal })
          }
        }
      }
    }
    for (const { signal } of matches.values()) signal.treeCount++
    return { tree, matches }
  })
  return profiles
    .map(({ tree, matches }) => {
      const reasons = [...matches.values()]
        .map(({ label, core, signal }) => {
          // A specialist bonus is a stronger match than a stat offered throughout the roster.
          const weight = signal.weight * Math.log2(1 + trees.length / signal.treeCount) * (core ? 1.5 : 1)
          return { weight, text: signal.source + ' · ' + label }
        })
        .sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text))
      return {
        id: tree.id,
        name: tree.name,
        score: reasons.reduce((sum, r) => sum + r.weight, 0),
        reason: reasons[0]?.text
      }
    })
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, data.destinyRules.maxSlottedTrees)
}
