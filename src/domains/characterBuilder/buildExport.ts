import { spellAction, spellModel } from './spellbook'
import { pastLifeProgress } from './pastLives'
import { splitMessages } from '../../shared/serialization/forumText'
import { treeCurrency, type Catalog, type TreeNode } from './catalog'
import { pointTomeBonuses, racialAPTomeNames, trainedCharacterLevel, type Build, type Decision } from './model'
import { destinyUnlockCount, featChoiceDetails, type Sheet } from './sheet'

type Purchase = Extract<Decision, { kind: 'rank' }> & { level: number }

// Wrap between picks so a feat or spell name stays together in the share text.
function listLines(names: string[], separator = ', ') {
  const lines: string[] = []
  for (const name of names) {
    const last = lines.at(-1)
    if (last && last.length + separator.length + name.length <= 52) lines[lines.length - 1] += separator + name
    else lines.push(name)
  }
  return lines.join('\n')
}

function table(rows: string[][]) {
  const widths = rows.reduce<number[]>((width, cells) => {
    cells.slice(0, -1).forEach((cell, i) => {
      width[i] = Math.max(width[i] ?? 0, cell.length)
    })
    return width
  }, [])
  return rows.flatMap((cells) => {
    const prefix = cells
      .slice(0, -1)
      .map((cell, i) => cell.padEnd(widths[i]) + '  ')
      .join('')
    return (cells.at(-1) ?? '').split('\n').map((line, i) => (i ? ' '.repeat(prefix.length) : prefix) + line)
  })
}

// A range means the same choice is made at each level in it.
function levelRuns(entries: { level: number; value: string }[]) {
  const runs: { first: number; last: number; value: string }[] = []
  for (const { level, value } of entries) {
    const prev = runs.at(-1)
    if (prev && prev.last + 1 === level && prev.value === value) prev.last = level
    else runs.push({ first: level, last: level, value })
  }
  return runs.map(({ first, last, value }) => ['L' + String(first) + (first === last ? '' : '–' + String(last)), value])
}

const times = (n: number) => (n > 1 ? ' ×' + String(n) : '')
const abilityName = (name: string) => name.slice(0, 3).toUpperCase()
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()

function append<K, V>(groups: Map<K, V[]>, key: K, item: V) {
  const entries = groups.get(key)
  if (entries) entries.push(item)
  else groups.set(key, [item])
}

function collectTraining(build: Build, data: Catalog, sheet: Sheet) {
  const iconic = data.classes.get(build.iconicId ?? -1)
  let end = 0
  const classes: { level: number; value: string }[] = []
  const skills: typeof classes = []
  const increases = new Map<string, number[]>()
  const choices: string[][] = []
  const featDetails = featChoiceDetails(data)
  const purchases = new Map<number, Purchase[]>()
  const slotted = new Map<number, number>()
  function recordDecision(d: Decision, n: number, picks: Map<string, string[]>, spent: Map<string, number>) {
    switch (d.kind) {
      case 'ability':
        append(increases, d.ability, n)
        break
      case 'tome':
        append(picks, 'Tome', abilityName(d.ability) + ' +' + String(d.bonus))
        break
      case 'skill': {
        const skill = data.skills.get(d.id)
        if (skill) spent.set(skill.name, (spent.get(skill.name) ?? 0) + d.points)
        break
      }
      case 'feat': {
        const name = data.feats.get(d.id)?.name
        if (!name) break
        const detail = featDetails.get(d.id)
        append(picks, d.slot, detail ? name + ' (' + detail + ')' : name)
        break
      }
      case 'spell': {
        const spell = data.spells.get(d.spellId)
        if (spell) {
          const cls = data.classes.get(d.classId ?? sheet.trainedClassByLevel.get(n) ?? -1)
          const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
          if (cls && book) {
            const action = spellAction(d, spellModel(cls, book))
            append(picks, cls.name + ' · ' + action, spell.name)
          }
        }
        break
      }
      case 'slotTree':
        slotted.set(d.tree, n)
        break
      case 'rank':
        append(purchases, d.tree, { ...d, level: n })
        break
    }
  }
  const issuesByLevel = Map.groupBy(sheet.issues, (issue) => issue.level)
  for (const [i, level] of build.levels.entries()) {
    const n = i + 1
    const classId = sheet.trainedClassByLevel.get(n)
    const cls = classId == null ? undefined : data.classes.get(classId)
    if (cls) {
      end = n
      classes.push({ level: n, value: cls.name })
    }
    const invalid = new Set(issuesByLevel.get(n)?.map((issue) => issue.index))
    const spent = new Map<string, number>()
    const picks = new Map<string, string[]>()
    for (const [j, d] of level.decisions.entries()) {
      if (d.kind === 'toggle' || invalid.has(j)) continue
      end = n
      recordDecision(d, n, picks, spent)
    }
    for (const [slot, names] of picks) choices.push(['L' + String(n), slot, listLines(names)])
    if (spent.size)
      skills.push({
        level: n,
        value: listLines(
          [...spent].map(([name, points]) => name + ' ' + String(points)).sort((a, b) => a.localeCompare(b))
        )
      })
  }
  return {
    iconic,
    end: Math.max(end, Math.min(build.plannedLevel ?? 0, sheet.level)),
    classes,
    skills,
    increases,
    choices,
    purchases,
    slotted
  }
}

function accountBonuses(build: Build, data: Catalog, iconic: boolean) {
  const destinyCount = destinyUnlockCount(build, data)
  return [
    ...(build.creation?.unlocked32 ? ['32-point unlock'] : []),
    ...(iconic && build.creation?.iconicProfile === 'custom' ? ['Custom iconic profile'] : []),
    ...(build.reaperPoints ? [String(build.reaperPoints) + ' RP earned'] : []),
    ...(destinyCount ? [String(destinyCount) + ' destinies unlocked'] : [])
  ]
}

function setupRows(build: Build, data: Catalog, sheet: Sheet, training: ReturnType<typeof collectTraining>) {
  const { iconic, end, classes, increases, purchases, slotted } = training
  const race = data.races.get(iconic?.raceId ?? build.raceId ?? -1)
  const attained = Math.min(end, trainedCharacterLevel(sheet))
  const setup = [
    [
      race?.name,
      iconic?.name,
      build.alignment,
      attained ? 'L' + String(attained) : '',
      end > attained ? 'Planned through L' + String(end) : ''
    ]
      .filter(Boolean)
      .join(' · '),
    listLines(
      levelRuns(classes).map(([range, name]) => range + ' ' + name),
      ' · '
    ),
    sheet.pointBuy.rows.map((r) => abilityName(r.ability) + ' ' + String(r.score)).join('  ')
  ]
  for (const [ability, levels] of increases)
    setup.push(abilityName(ability) + ' +1 at ' + levels.map((n) => 'L' + String(n)).join(', '))
  const account = accountBonuses(build, data, !!iconic)
  if (account.length) setup.push(listLines(account, ' · '))
  const bonuses = pointTomeBonuses(build)
  const tomes = [
    ...(build.supremeTome ? ['Supreme +' + String(build.supremeTome)] : []),
    ...Object.entries(build.tomes)
      .filter(([, n]) => n > 0)
      .map(([name, n]) => abilityName(name) + ' +' + String(n)),
    ...Object.entries(build.skillTomes)
      .flatMap(([id, n]) => {
        const skill = data.skills.get(Number(id))
        return n > 0 && skill ? [skill.name + ' +' + String(n)] : []
      }),
    ...(bonuses.racial ? [racialAPTomeNames[bonuses.racial]] : []),
    ...(build.universalAPTomes?.map((source) => `Universal AP +1 (${source})`) ??
      (bonuses.universal ? ['Universal AP +' + String(bonuses.universal)] : [])),
    ...(build.destinyPointTomes?.map((source) => `Destiny +1 (${source})`) ??
      (bonuses.destiny ? ['Destiny +' + String(bonuses.destiny)] : [])),
    ...(bonuses.fate ? ['Tome of Fate +' + String(bonuses.fate)] : [])
  ]
  if (tomes.length) setup.push('Tomes: ' + listLines(tomes))
  for (const [id, level] of slotted) {
    const tree = data.treeIndex.get(id)
    if (tree && !purchases.has(id)) setup.push(tree.name + ' · slot L' + String(level))
  }
  return setup.filter(Boolean)
}

function rankRow(node: TreeNode, ranks: Purchase[]) {
  const steps: { name: string; count: number }[] = []
  for (const d of ranks) {
    const choice = node?.ranks.find((r) => r.rank === d.rank)?.choices.find((c) => c.id === d.choice)
    const name = choice?.name ?? node.name
    const prev = steps.at(-1)
    if (prev?.name === name) prev.count++
    else steps.push({ name, count: 1 })
  }
  const entries = Map.groupBy(ranks, (d) => d.level)
  const when = [...entries]
    .map(([level, atLevel]) => 'L' + String(level) + (entries.size > 1 ? times(atLevel.length) : ''))
    .join(', ')
  const pools = ranks.some((d) => d.pool === 'Racial AP' || d.pool === 'Universal AP')
    ? ' (' + ranks.map((d) => d.pool).join(', ') + ')'
    : ''
  const path = steps.map(({ name, count }) => name + times(count)).join(' → ')
  return [node?.tier ? 'T' + String(node.tier) : 'Core', when, path + pools]
}

function treeSection(id: number, bought: Purchase[], slot: number | undefined, data: Catalog, sheet: Sheet) {
  const tree = data.trees.get(id)
  const index = data.treeIndex.get(id)
  if (!tree || !index) return
  let kind = 'Enhancement'
  if (index?.kind === 'epic-destiny') kind = 'Destiny'
  if (index?.kind === 'reaper') kind = 'Reaper'
  const title = [
    kind + ' · ' + index.name,
    index && String(sheet.spent.get(id) ?? 0) + ' ' + treeCurrency(index),
    slot && 'slot L' + String(slot)
  ]
    .filter(Boolean)
    .join(' · ')
  const rows = [...Map.groupBy(bought, (d) => d.location)].flatMap(([location, ranks]) => {
    const node = tree.nodes.find(entry => entry.location === location)
    return node ? [rankRow(node, ranks)] : []
  })
  return [title, ...table(rows)].join('\n')
}

export function characterExport(build: Build, data: Catalog, sheet: Sheet) {
  if (sheet.pointBuy.error) throw new RangeError(sheet.pointBuy.error)
  const blocks: string[] = []
  const section = (title: string, lines: string[]) => {
    if (lines.length) blocks.push([title, ...lines].join('\n'))
  }
  const training = collectTraining(build, data, sheet)
  const { choices, skills, purchases, slotted } = training
  section(oneLine(build.name) || 'Unnamed character', setupRows(build, data, sheet, training))
  section('Level choices', table(choices))
  const prepared = new Map<string, string[]>()
  for (const ref of sheet.learned) {
    if (!ref.prepared) continue
    const cls = data.classes.get(ref.classId)
    const spell = data.spells.get(ref.spellId)
    if (cls && spell)
      append(
        prepared,
        cls.name + ' L' + String(ref.spellLevel),
        spell.name + (ref.prepared === 'automatic' ? ' (automatic)' : '')
      )
  }
  section('Prepared spells', table([...prepared].map(([label, names]) => [label, listLines(names)])))
  section('Skill points per level', table(levelRuns(skills)))

  for (const [id, bought] of purchases) {
    const text = treeSection(id, bought, slotted.get(id), data, sheet)
    if (text) blocks.push(text)
  }
  const { selectableIds } = pastLifeProgress(data, build.pastLives)
  const pastLives = [...Map.groupBy(build.pastLives, (id) => id)].flatMap(([id, copies]) => {
    const feat = data.feats.get(id)
    return feat && selectableIds.has(id) && sheet.feats.has(id)
      ? [feat.name + times(Math.min(copies.length, feat.maxAcquisitions ?? 1))] : []
  })
  if (pastLives.length) section('Past lives', [listLines(pastLives.toSorted((a, b) => a.localeCompare(b)))])
  const body = blocks.join('\n\n')
  const fence = '```'
  const discordBlock = (text: string) => fence + '\n' + text + '\n' + fence
  const safe = blocks.map((block) =>
    block.replaceAll('@', '@\u200b').replace(/`{3,}/g, (run) => run.split('').join('\u200b'))
  )
  return {
    discord: discordBlock(safe.join('\n\n')),
    messages: splitMessages(safe, 2000 - 2 * (fence.length + 1)).map(discordBlock),
    forum: '[CODE]\n' + body.replace(/\[\/code\]/gi, (tag) => '[\u200b' + tag.slice(1)) + '\n[/CODE]'
  }
}
