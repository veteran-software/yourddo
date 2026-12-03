import { treeCurrency, type Catalog } from './catalog'
import type { Build, Decision } from './model'
import { destinyUnlockCount, type Sheet } from './sheet'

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
    return cells[cells.length - 1].split('\n').map((line, i) => (i ? ' '.repeat(prefix.length) : prefix) + line)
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

export function characterExport(build: Build, data: Catalog, sheet: Sheet) {
  const blocks: string[] = []
  const section = (title: string, lines: string[]) => {
    if (lines.length) blocks.push([title, ...lines].join('\n'))
  }
  const iconic = data.classes.get(build.iconicId ?? -1)
  const race = data.races.get(iconic?.raceId ?? build.raceId ?? -1)
  let end = iconic ? 1 : 0
  const skillName = (id: number) => data.skills.get(id)?.name ?? 'Unknown skill'
  const treeName = (id: number) => data.treeIndex.get(id)?.name ?? 'Unknown tree'
  const classes: { level: number; value: string }[] = []
  const skills: typeof classes = []
  const increases = new Map<string, number[]>()
  const choices: string[][] = []
  const purchases = new Map<number, Purchase[]>()
  const slotted = new Map<number, number>()
  const issuesByLevel = Map.groupBy(sheet.issues, (issue) => issue.level)
  for (const [i, level] of build.levels.entries()) {
    const n = i + 1
    const classId = (i === 0 ? iconic?.startingClassId : undefined) ?? level.classId
    if (classId != null) {
      end = n
      classes.push({ level: n, value: data.classes.get(classId)?.name ?? 'Unknown class' })
    }
    const invalid = new Set(issuesByLevel.get(n)?.map((issue) => issue.index))
    const spent = new Map<number, number>()
    const picks = new Map<string, string[]>()
    function pick(slot: string, name: string) {
      const names = picks.get(slot) ?? []
      names.push(name)
      picks.set(slot, names)
    }
    for (const [j, d] of level.decisions.entries()) {
      if (d.kind === 'toggle' || invalid.has(j)) continue
      end = n
      switch (d.kind) {
        case 'ability': {
          const levels = increases.get(d.ability) ?? []
          levels.push(n)
          increases.set(d.ability, levels)
          break
        }
        case 'tome':
          pick('Tome', abilityName(d.ability) + ' +' + String(d.bonus))
          break
        case 'skill':
          spent.set(d.id, (spent.get(d.id) ?? 0) + d.points)
          break
        case 'feat':
          pick(d.slot, data.feats.get(d.id)?.name ?? 'Unknown feat')
          break
        case 'spell':
          pick('Spell', data.spells.get(d.spellId)?.name ?? 'Unknown spell')
          break
        case 'slotTree':
          slotted.set(d.tree, n)
          break
        case 'rank': {
          const ranks = purchases.get(d.tree) ?? []
          ranks.push({ ...d, level: n })
          purchases.set(d.tree, ranks)
          break
        }
      }
    }
    for (const [slot, names] of picks) choices.push(['L' + String(n), slot, listLines(names)])
    if (spent.size)
      skills.push({
        level: n,
        value: listLines(
          [...spent].map(([id, points]) => skillName(id) + ' ' + String(points)).sort((a, b) => a.localeCompare(b))
        )
      })
  }

  const setup = [
    [race?.name, iconic?.name, build.alignment, end ? 'L' + String(end) : ''].filter(Boolean).join(' · '),
    listLines(
      levelRuns(classes).map(([range, name]) => range + ' ' + name),
      ' · '
    ),
    sheet.pointBuy.rows.map((r) => abilityName(r.ability) + ' ' + String(r.score)).join('  ')
  ]
  for (const [ability, levels] of increases)
    setup.push(abilityName(ability) + ' +1 at ' + levels.map((n) => 'L' + String(n)).join(', '))
  const destinyCount = destinyUnlockCount(build, data)
  const account = [
    ...(build.creation?.unlocked32 ? ['32-point unlock'] : []),
    ...(iconic && build.creation?.iconicProfile === 'custom' ? ['Custom iconic profile'] : []),
    ...(build.racialAP ? [String(build.racialAP) + ' racial AP'] : []),
    ...(build.universalAP ? [String(build.universalAP) + ' universal AP'] : []),
    ...(build.inherentFate ? [String(build.inherentFate) + ' inherent Fate'] : []),
    ...(build.reaperPoints ? [String(build.reaperPoints) + ' RP earned'] : []),
    ...(destinyCount ? [String(destinyCount) + ' destinies unlocked'] : [])
  ]
  if (account.length) setup.push(listLines(account, ' · '))
  const lives = Object.entries(build.creation?.reincarnations ?? {}).filter(([, count]) => count)
  if (lives.length) setup.push('Reincarnations: ' + lives.map(([name, count]) => name + ' ' + String(count)).join(', '))
  const tomes = [
    ...(build.supremeTome ? ['Supreme +' + String(build.supremeTome)] : []),
    ...Object.entries(build.tomes)
      .filter(([, n]) => n > 0)
      .map(([name, n]) => abilityName(name) + ' +' + String(n)),
    ...Object.entries(build.skillTomes)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => skillName(Number(id)) + ' +' + String(n)),
    ...(build.destinyTomes ? ['Destiny +' + String(build.destinyTomes)] : [])
  ]
  if (tomes.length) setup.push('Tomes: ' + listLines(tomes))
  for (const [id, level] of slotted) if (!purchases.has(id)) setup.push(treeName(id) + ' · slot L' + String(level))
  section(oneLine(build.name) || 'Unnamed character', setup.filter(Boolean))
  section('Level choices', table(choices))
  section('Skill points per level', table(levelRuns(skills)))

  for (const [id, bought] of purchases) {
    const tree = data.trees.get(id)
    const index = data.treeIndex.get(id)
    const kind = index?.kind === 'reaper' ? 'Reaper' : index?.kind === 'epic-destiny' ? 'Destiny' : 'Enhancement'
    const slot = slotted.get(id)
    const title = [
      kind + ' · ' + treeName(id),
      index && String(sheet.spent.get(id) ?? 0) + ' ' + treeCurrency(index),
      slot && 'slot L' + String(slot)
    ]
      .filter(Boolean)
      .join(' · ')
    const rows: string[][] = []
    for (const [location, ranks] of Map.groupBy(bought, (d) => d.location)) {
      const node = tree?.nodes.find((entry) => entry.location === location)
      const steps: { name: string; count: number }[] = []
      for (const d of ranks) {
        const choice = node?.ranks.find((r) => r.rank === d.rank)?.choices.find((c) => c.id === d.choice)
        const name = choice?.name ?? node?.name ?? 'Unknown ability'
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
      rows.push([node?.tier ? 'T' + String(node.tier) : 'Core', when, path + pools])
    }
    section(title, table(rows))
  }
  const pastLives = [...Map.groupBy(build.pastLives, (id) => id)].map(
    ([id, copies]) => (data.feats.get(id)?.name ?? 'Unknown past life') + times(copies.length)
  )
  if (pastLives.length) section('Past lives', [listLines(pastLives.sort((a, b) => a.localeCompare(b)))])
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

// Prefer complete sections, then rows. Account for the fences in every message.
function splitMessages(blocks: string[], limit: number) {
  const messages: string[] = []
  let part = ''
  for (const block of blocks) {
    if (part && part.length + 2 + block.length <= limit) {
      part += '\n\n' + block
      continue
    }
    if (part) messages.push(part)
    part = ''
    for (let line of block.split('\n')) {
      if (part && part.length + 1 + line.length > limit) {
        messages.push(part)
        part = ''
      }
      while (line.length > limit) {
        const cut = /[\uD800-\uDBFF]/.test(line[limit - 1]) ? limit - 1 : limit
        messages.push(line.slice(0, cut))
        line = line.slice(cut)
      }
      part = part ? part + '\n' + line : line
    }
  }
  if (part) messages.push(part)
  return messages
}
