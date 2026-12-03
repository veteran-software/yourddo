import { escapeBbCode, escapeMarkdown } from '../../shared/serialization/forumText'
import { treeCurrency, type Catalog } from './catalog'
import { lastPlannedLevel, type Build, type Decision } from './model'
import type { Sheet } from './sheet'

interface Block {
  title: string
  depth: 1 | 2 | 3
  rows: string[]
}

function points(n: number) {
  return String(n) + (n === 1 ? ' point' : ' points')
}

export function characterExport(build: Build, data: Catalog, sheet: Sheet) {
  const blocks: Block[] = []
  const section = (title: string, depth: Block['depth'], rows: string[] = []) => blocks.push({ title, depth, rows })
  const iconic = data.classes.get(build.iconicId ?? -1)
  const race = data.races.get(iconic?.raceId ?? build.raceId ?? -1)
  const classes = [...sheet.classes].map(
    ([id, count]) => (data.classes.get(id)?.name ?? 'Unknown class') + ' ' + String(count)
  )
  section(build.name.trim() || 'Unnamed character', 1, [
    [race?.name, iconic?.name, build.alignment, ...classes].filter(Boolean).join(' · ')
  ])
  const levelUps = new Map<string, number[]>()
  const levelBlocks: Block[] = []
  const rankNames = new Map<string, Set<string>>()
  const tomes = new Map(Object.entries(build.tomes))
  const skillName = (id: number) => data.skills.get(id)?.name ?? 'Unknown skill'
  const rankName = (d: Extract<Decision, { kind: 'rank' }>) => {
    const node = data.trees.get(d.tree)?.nodes.find((n) => n.location === d.location)
    return (
      node?.ranks.find((r) => r.rank === d.rank)?.choices.find((c) => c.id === d.choice)?.name ??
      node?.name ??
      'Unknown ability'
    )
  }
  const treeName = (id: number) => data.treeIndex.get(id)?.name ?? 'Unknown tree'
  const end = Math.max(iconic ? 1 : 0, lastPlannedLevel(build.levels))
  for (const [i, level] of build.levels.slice(0, end).entries()) {
    const n = i + 1
    const cls = data.classes.get((i === 0 ? iconic?.startingClassId : undefined) ?? level.classId ?? -1)
    const issues = new Set(sheet.issues.filter((issue) => issue.level === n).map((issue) => issue.index))
    const rows: string[] = []
    const skills = new Map<number, number>()
    for (const [index, d] of level.decisions.entries()) {
      if (issues.has(index)) continue
      switch (d.kind) {
        case 'ability': {
          const levels = levelUps.get(d.ability) ?? []
          levels.push(n)
          levelUps.set(d.ability, levels)
          rows.push(d.ability + ' +1')
          break
        }
        case 'tome':
          tomes.set(d.ability, Math.max(tomes.get(d.ability) ?? 0, d.bonus))
          rows.push(d.ability + ' tome +' + String(d.bonus))
          break
        case 'skill':
          skills.set(d.id, (skills.get(d.id) ?? 0) + d.points)
          break
        case 'feat':
          rows.push(d.slot + ' feat · ' + (data.feats.get(d.id)?.name ?? 'Unknown feat'))
          break
        case 'spell':
          rows.push('Spell · ' + (data.spells.get(d.spellId)?.name ?? 'Unknown spell'))
          break
        case 'rank': {
          const key = String(d.tree) + '/' + String(d.location)
          const names = rankNames.get(key) ?? new Set<string>()
          const name = rankName(d)
          names.add(name)
          rankNames.set(key, names)
          rows.push(treeName(d.tree) + ' · ' + name + ' · rank ' + String(d.rank))
          break
        }
        case 'slotTree':
          rows.push('Destiny slot · ' + treeName(d.tree))
          break
        case 'toggle':
          rows.push(
            (d.active ? 'Activate' : 'Deactivate') + ' · ' + (sheet.sources.get(d.id)?.feature.name ?? 'Unknown stance')
          )
          break
      }
    }
    if (skills.size)
      rows.push('Skill points · ' + [...skills].map(([id, spent]) => skillName(id) + ' ' + String(spent)).join(', '))
    levelBlocks.push({ title: ['Level ' + String(n), cls?.name].filter(Boolean).join(' · '), depth: 3, rows })
  }
  section(
    'Ability spends',
    2,
    sheet.pointBuy.rows.map((r) => {
      const increases = levelUps.get(r.ability) ?? []
      return [
        r.ability,
        'start ' + String(r.score),
        ...(r.cost === null ? [] : [points(r.cost)]),
        ...(increases.length ? ['+1 at ' + increases.map((n) => 'L' + String(n)).join(', ')] : [])
      ].join(' · ')
    })
  )
  const skillRows = [...sheet.skillPointsSpent]
    .map(
      ([id, n]) =>
        skillName(id) +
        ' · ' +
        points(n) +
        ' · ' +
        String(sheet.skills.get(id) ?? 0) +
        ((sheet.skills.get(id) ?? 0) === 1 ? ' rank' : ' ranks')
    )
    .sort()
  if (skillRows.length) section('Skill spends', 2, skillRows)
  const tomeRows = [
    ...(build.supremeTome ? ['Supreme Tome of Ability +' + String(build.supremeTome)] : []),
    ...[...tomes].filter(([, n]) => n > 0).map(([name, n]) => name + ' +' + String(n)),
    ...Object.entries(build.skillTomes)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => skillName(Number(id)) + ' +' + String(n)),
    ...(build.destinyTomes ? ['Destiny Tome · ' + points(build.destinyTomes)] : [])
  ]
  if (tomeRows.length) section('Tomes', 2, tomeRows)
  const lives = Map.groupBy(build.pastLives, (id) => id)
  const pastLives = [...lives].flatMap(([id, copies]) => {
    const feat = data.feats.get(id)
    return feat ? [feat.name + (copies.length > 1 ? ' ×' + String(copies.length) : '')] : []
  })
  if (pastLives.length) section('Past lives', 2, pastLives.sort())
  if (levelBlocks.length) {
    section('Level plan', 2)
    blocks.push(...levelBlocks)
  }

  const trees = [...sheet.spent].sort(([a], [b]) => treeName(a).localeCompare(treeName(b)))
  const category = (id: number) => {
    const kind = data.treeIndex.get(id)?.kind
    if (kind === 'epic-destiny') return 'Epic destinies'
    if (kind === 'reaper') return 'Reaper trees'
    return 'Enhancements'
  }
  for (const group of ['Enhancements', 'Epic destinies', 'Reaper trees']) {
    const purchased = trees.filter(([id]) => category(id) === group)
    if (!purchased.length) continue
    section(group, 2)
    for (const [id, spent] of purchased) {
      const tree = data.trees.get(id)
      const rows = [...(tree?.nodes ?? [])]
        .sort((a, b) => a.tier - b.tier || a.location - b.location)
        .flatMap((node) => {
          const key = String(id) + '/' + String(node.location)
          const d = sheet.ranks.get(key)
          if (!d) return []
          const names = [...(rankNames.get(key) ?? [rankName(d)])].join(' → ')
          return [
            (node.tier ? 'T' + String(node.tier) : 'Core') +
              ' · ' +
              names +
              ' · ' +
              String(d.rank) +
              '/' +
              String(node.ranks.length)
          ]
        })
      const unit = tree ? treeCurrency(tree) : ''
      section(treeName(id) + ' · ' + String(spent) + ' ' + unit, 3, rows)
    }
  }
  function render(forum: boolean) {
    const escape = (value: string) => {
      const line = value.replace(/\s+/g, ' ').trim()
      return forum
        ? escapeBbCode(line)
        : escapeMarkdown(line)
            .replace(/([|<>[\]])/g, '\\$1')
            .replaceAll('@', '@\u200b')
    }
    return blocks.map(({ title, rows, depth }) => {
      const name = escape(title)
      const heading = forum
        ? depth === 1
          ? '[size=6][b]' + name + '[/b][/size]'
          : depth === 2
            ? '[size=5][b]' + name + '[/b][/size]'
            : '[b]' + name + '[/b]'
        : '#'.repeat(depth) + ' ' + name
      if (!rows.length) return heading
      if (depth === 1) return heading + '\n' + rows.map(escape).join('\n')
      const list = rows.map((row) => (forum ? '[*]' : '- ') + escape(row)).join('\n')
      return heading + '\n' + (forum ? '[list]\n' + list + '\n[/list]' : list)
    })
  }
  const discord = render(false)
  return { discord: discord.join('\n\n'), messages: discordMessages(discord), forum: render(true).join('\n\n') }
}

// Keep levels and trees together whenever the complete block fits one Discord message.
function discordMessages(blocks: string[]) {
  const messages: string[] = []
  let current = ''
  for (const block of blocks) {
    if (current && current.length + 2 + block.length <= 2000) {
      current += '\n\n' + block
      continue
    }
    if (current) messages.push(current)
    current = ''
    for (let line of block.split('\n')) {
      if (current && current.length + 1 + line.length > 2000) {
        messages.push(current)
        current = ''
      }
      while (line.length > 2000) {
        const cut = /[\uD800-\uDBFF]/.test(line[1999]) ? 1999 : 2000
        messages.push(line.slice(0, cut))
        line = line.slice(cut)
      }
      current = current ? current + '\n' + line : line
    }
  }
  if (current) messages.push(current)
  return messages
}
