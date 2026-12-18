import { spellCapacity } from './spellbook'
import { keyedEntries } from '../../shared/ui/keyedEntries'
import { Accordion, ActionIcon, Badge, Button, Paper, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import {
  IconAdjustments,
  IconInfoCircle,
  IconListDetails,
  IconSearch,
  IconShield,
  IconSparkles,
  IconX
} from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { BuilderInfoModal } from './BuilderInfoModal'
import { StatBreakdown } from './StatBreakdown'
import { GameIcon } from './artwork'
import {
  isSheetToggle,
  stanceFamily,
  stancesConflict,
  castingChoiceNames,
  resolveCasting,
  type Catalog,
  type Feature,
  type Skill
} from './catalog'
import { isAbility, type Decision } from './model'
import { skillScore, type Sheet } from './sheet'
import styles from './builder.module.css'

const modifierGroups = {
  scores: 'Ability scores',
  defense: 'Defense & saves',
  combat: 'Combat',
  magic: 'Spellcasting',
  skills: 'Skills',
  resources: 'Class resources',
  movement: 'Movement',
  progression: 'Build progression',
  other: 'Other modifiers'
}
function modifierGroup(name: string, skills: ReadonlyMap<string, Skill>): keyof typeof modifierGroups {
  const base = name.replace(/ \(Reaper only\)$/, '')
  if (skills.has(base)) return 'skills'
  if (isAbility(base)) return 'scores'
  if (/past life| trained$|destiny point|fate point/i.test(base)) return 'progression'
  if (/movement|run speed|swim speed|tumble speed/i.test(base)) return 'movement'
  if (/ uses$|turn undead|action boosts?|bardic music|ki generation/i.test(base)) return 'resources'
  if (
    /save(?! dc)|saving throw|resist|fortif(?!ication bypass)|armor class|hit points|dodge(?! bypass)|absorp|sheltering|healing amp|damage reduction|incorporeal|defen/i.test(
      base
    )
  )
    return 'defense'
  if (
    /spell|casting|caster|metamagic|cantrip|eldritch blast|(?:abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation) dc/i.test(
      base
    )
  )
    return 'magic'
  if (
    /attack|damage|critical|weapon|melee|ranged|strike|shot|strikethrough|tactic|accuracy|armor.piercing|off.?hand|sneak|rune arm|bypass/i.test(
      base
    )
  )
    return 'combat'
  return 'other'
}

export function ModifierPanel({
  sheet,
  skills
}: Readonly<{
  sheet: Pick<Sheet, 'totals' | 'activeChanges' | 'modifierSources' | 'stats' | 'skills'>
  skills: ReadonlyMap<number, Skill>
}>) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string[]>([])
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [closedMatches, setClosedMatches] = useState<string[]>([])
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const skillsByName = new Map([...skills.values()].map((skill) => [skill.name, skill]))
  const keys = new Set(sheet.totals.keys())
  for (const id of sheet.skills.keys()) {
    const skill = skills.get(id)
    if (skill) keys.add(skill.name)
  }
  const entries = [...keys]
    .sort((a, b) => a.localeCompare(b))
    .map((key) => {
      const name = key.replace(/ \((?:percentage points|%)\)$/, '')
      const skill = skillsByName.get(key)
      const score = skill && skillScore(sheet, skill)
      let activeAdjustment = sheet.activeChanges.get(key) ?? 0
      if (skill && score?.total != null && sheet.activeChanges.has(skill.keyAbility)) {
        const passiveAbility = (sheet.stats[skill.keyAbility] ?? 10) - (sheet.activeChanges.get(skill.keyAbility) ?? 0)
        activeAdjustment += score.abilityModifier - Math.floor((passiveAbility - 10) / 2)
      }
      return {
        key,
        name,
        activeAdjustment,
        group: modifierGroup(name, skillsByName),
        unit: name === key ? '' : '%',
        value: score?.total ?? sheet.totals.get(key) ?? 0,
        sources: score?.breakdown ?? sheet.modifierSources.get(key) ?? [],
        isSkill: Boolean(skill),
        untrained: score?.total === null
      }
    })
    .filter(({ name, group }) =>
      words.every((word) => (name + ' ' + modifierGroups[group]).toLowerCase().includes(word))
    )
  const selected = entries.find((row) => row.key === detailKey)
  let totalLabel = 'Total modifier'
  if (selected?.untrained) totalLabel = 'Bonuses awaiting training'
  else if (selected?.isSkill) totalLabel = 'Total skill score'
  const contributions = selected?.sources ?? []
  const byGroup = Map.groupBy(entries, (entry) => entry.group)
  const groups = (Object.keys(modifierGroups) as (keyof typeof modifierGroups)[]).filter((group) => byGroup.has(group))
  const searching = words.length > 0
  const updateQuery = (value: string) => {
    setQuery(value)
    setClosedMatches([])
  }
  const clearFilter = () => {
    updateQuery('')
    input.current?.focus()
  }
  return (
    <Paper withBorder component='section' aria-label='Calculated modifiers' className={styles.panel}>
      <Title order={3} size='h5' className={styles.panelTitle}>
        <IconAdjustments size={18} />
        Calculated modifiers
      </Title>
      {keys.size === 0 ? (
        <Text className={styles.panelBody} size='sm' c='dimmed'>
          No numeric modifiers in this build yet.
        </Text>
      ) : (
        <>
          <div className={styles.panelBody}>
            <TextInput
              ref={input}
              type='search'
              aria-label='Filter calculated modifiers'
              placeholder='Filter by modifier or group'
              value={query}
              onChange={(event) => {
                updateQuery(event.currentTarget.value)
              }}
              leftSection={<IconSearch size={16} />}
              rightSection={
                query && (
                  <ActionIcon variant='subtle' color='gray' aria-label='Clear modifier filter' onClick={clearFilter}>
                    <IconX size={15} />
                  </ActionIcon>
                )
              }
            />
          </div>
          {groups.length ? (
            <Accordion
              multiple
              variant='default'
              order={4}
              classNames={{ control: styles.modifierControl, content: styles.modifierContent }}
              value={searching ? groups.filter((g) => !closedMatches.includes(g)) : open}
              onChange={
                searching
                  ? (next) => {
                      setClosedMatches(groups.filter((g) => !next.includes(g)))
                    }
                  : setOpen
              }
            >
              {groups.map((group) => {
                const rows = byGroup.get(group) ?? []
                return (
                  <Accordion.Item key={group} value={group}>
                    <Accordion.Control>
                      <span className={styles.modifierLabel}>
                        {modifierGroups[group]}
                        <Badge size='sm' variant='light' color='gray'>
                          {rows.length}
                        </Badge>
                      </span>
                    </Accordion.Control>
                    <Accordion.Panel>
                      <dl className={styles.modifierList}>
                        {rows.map(({ key, name, value, unit, untrained, activeAdjustment }) => (
                          <div key={key}>
                            <dt>{name}</dt>
                            <dd className={styles.modifierAmount}>
                              <div>
                                <strong>
                                  {untrained ? 'Requires training' : String(value) + unit}
                                </strong>
                                {activeAdjustment !== 0 && (
                                  <small>
                                    Active adjustment {activeAdjustment}
                                    {unit}
                                  </small>
                                )}
                              </div>
                              <ActionIcon
                                variant='subtle'
                                color='gray'
                                size='md'
                                aria-label={'Show sources for ' + name}
                                onClick={() => {
                                  setDetailKey(key)
                                }}
                              >
                                <IconInfoCircle size={17} />
                              </ActionIcon>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </Accordion.Panel>
                  </Accordion.Item>
                )
              })}
            </Accordion>
          ) : (
            <Stack gap={4} className={styles.panelBody}>
              <Text size='sm' role='status'>
                No matching modifiers.
              </Text>
              <Button variant='subtle' size='compact-sm' onClick={clearFilter}>
                Clear filter
              </Button>
            </Stack>
          )}
        </>
      )}
      <StatBreakdown
        title={selected?.name}
        close={() => {
          setDetailKey(null)
        }}
        closeLabel='Close modifier details'
        totalLabel={totalLabel}
        total={String(selected?.value ?? 0) + (selected?.unit ?? '')}
        rows={contributions.map((c) => ({ ...c, amount: String(c.value) + (selected?.unit ?? '') }))}
        empty='No sources currently contribute to this modifier.'
      />
    </Paper>
  )
}

const featurePanels = [
  { title: 'Stances', singular: 'Stance', icon: IconShield, empty: 'No stances or mantles available yet.' },
  { title: 'Abilities', singular: 'Ability', icon: IconSparkles, empty: 'No tree abilities acquired yet.' },
  { title: 'Feats', singular: 'Feat', icon: IconListDetails, empty: 'No feats acquired yet.' }
] as const

export function FeaturePanels({
  sheet,
  add
}: Readonly<{
  sheet: Pick<Sheet, 'sources' | 'active' | 'automatic' | 'feats'>
  add: (d: Decision) => void
}>) {
  const [detail, setDetail] = useState<{
    feature: Feature
    label: string
    treeName?: string
    panel: (typeof featurePanels)[number]
  } | null>(null)
  const sources = Map.groupBy(
    [...sheet.sources.values()].sort(
      (a, b) =>
        a.feature.name.localeCompare(b.feature.name) ||
        (a.treeName ?? '').localeCompare(b.treeName ?? '') ||
        (a.treeRank ?? 0) - (b.treeRank ?? 0)
    ),
    ({ feature }) => {
      if (isSheetToggle(feature)) return 'Stances'
      return sheet.feats.has(feature.id) ? 'Feats' : 'Abilities'
    }
  )
  return (
    <>
      {featurePanels.map((panel) => {
        const { title, icon: Icon, empty } = panel
        const rows = sources.get(title) ?? []
        return (
          <Paper key={title} component='section' aria-label={title} withBorder className={styles.panel}>
            <Title order={3} size='h5' className={styles.panelTitle}>
              <Icon size={18} />
              {title}
              <Badge variant='light' color='gray' size='sm' ml='auto'>
                {rows.length}
              </Badge>
            </Title>
            {rows.length === 0 ? (
              <Text size='sm' c='dimmed' className={styles.panelBody}>
                {empty}
              </Text>
            ) : (
              <ul className={styles.featureList}>
                {rows.map(({ feature: f, count, treeName, treeRank }) => {
                  const rank =
                    title === 'Abilities' && treeRank
                      ? 'Rank ' +
                        (['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][treeRank] ??
                          String(treeRank))
                      : ''
                  const label = rank ? f.name + ' · ' + rank : f.name
                  const levels = sheet.automatic.get(f.id)
                  const family = stanceFamily(f)
                  const switchFrom =
                    title === 'Stances' && !sheet.active.has(f.id)
                      ? [...sheet.active].flatMap((id) => {
                          const other = sheet.sources.get(id)?.feature
                          return other && stancesConflict(other, f) ? [other.name] : []
                        })
                      : []
                  const type = family ?? f.abilityType?.replace(/([a-z])([A-Z])/g, '$1 $2')
                  return (
                    <li key={f.id}>
                      <GameIcon id={f.iconId} size={24} fallback={<Icon size={19} aria-hidden='true' />} />
                      <div className={styles.featureName}>
                        <Text size='sm' fw={600}>
                          {f.name}
                          {rank && <span className={styles.abilityRank}>{rank}</span>}
                          {count > 1 && ' ×' + String(count)}
                        </Text>
                        {title === 'Abilities' && treeName && (
                          <Text size='xs' c='dimmed'>
                            {treeName}
                          </Text>
                        )}
                        {type && (
                          <Text size='xs' c='dimmed' tt='capitalize'>
                            {type}
                          </Text>
                        )}
                        {switchFrom.length > 0 && (
                          <Text size='xs' c='dimmed' id={'stance-switch-' + String(f.id)}>
                            Replaces {switchFrom.join(', ')}
                          </Text>
                        )}
                        {levels?.length ? (
                          <Text size='xs' c='dimmed'>
                            Granted at level {levels.join(', ')}
                          </Text>
                        ) : null}
                      </div>
                      {f.description && (
                        <ActionIcon
                          size='lg'
                          variant='subtle'
                          color='gray'
                          aria-label={
                            'Details for ' + label + (title === 'Abilities' && treeName ? ' from ' + treeName : '')
                          }
                          onClick={() => {
                            setDetail({ feature: f, label, treeName, panel })
                          }}
                        >
                          <IconInfoCircle size={17} />
                        </ActionIcon>
                      )}
                      {title === 'Stances' && (
                        <Switch
                          size='md'
                          onLabel='On'
                          offLabel='Off'
                          aria-label={f.name}
                          aria-describedby={switchFrom.length ? 'stance-switch-' + String(f.id) : undefined}
                          checked={sheet.active.has(f.id)}
                          onChange={(event) => {
                            add({ kind: 'toggle', id: f.id, active: event.currentTarget.checked })
                          }}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </Paper>
        )
      })}
      <BuilderInfoModal
        title={detail?.label}
        context={[detail?.panel.singular, detail?.treeName ?? detail?.feature.category].filter(Boolean).join(' · ')}
        art={detail && <GameIcon id={detail.feature.iconId} size={40} fallback={<detail.panel.icon size={26} />} />}
        close={() => {
          setDetail(null)
        }}
        closeLabel='Close feature details'
      >
        {detail && (
          <>
            <div className={styles.infoDescription}>
              {keyedEntries(detail.feature.description?.trim().split(/\n\s*\n/) ?? []).map(
                ({ value: paragraph, key }) => (
                  <p key={key}>{paragraph}</p>
                )
              )}
            </div>
            {detail.panel.title === 'Stances' && (
              <dl className={styles.infoFacts}>
                <div>
                  <dt>Current state</dt>
                  <dd>{sheet.active.has(detail.feature.id) ? 'Active' : 'Inactive'}</dd>
                </div>
              </dl>
            )}
            {sheet.automatic.get(detail.feature.id)?.length ? (
              <dl className={styles.infoFacts}>
                <div>
                  <dt>Granted at level</dt>
                  <dd>{sheet.automatic.get(detail.feature.id)?.join(', ')}</dd>
                </div>
              </dl>
            ) : null}
          </>
        )}
      </BuilderInfoModal>
    </>
  )
}

export function SpellPanel({
  sheet,
  data
}: Readonly<{
  sheet: Sheet
  data: Catalog
}>) {
  const slots = [...sheet.classes].flatMap(([id, level]) => {
    const cls = data.classes.get(id)
    const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
    if (!cls || !book) return []
    const counts = Object.keys(book.spellsByLevel).flatMap((key) => {
      const c = spellCapacity(sheet, cls, book, Number(key))
      return c.unlocked ? ['L' + key + ' ' + String(c.used) + '/' + String(c.limit)] : []
    })
    return counts.length ? [{ cls, level, counts, label: book.knownSpellsByClassLevel ? 'known' : 'prepared' }] : []
  })
  const learned = sheet.learned.flatMap((ref) => {
    const spell = resolveCasting(data, ref) ?? data.spells.get(ref.spellId)
    if (!spell) return []
    const cls = data.classes.get(ref.classId)
    return [
      {
        key: `learned-${String(ref.classId)}-${String(ref.castingId)}`,
        group: ref.spellLevel,
        name: spell.name,
        icon: spell.iconId,
        choices: castingChoiceNames(data, spell),
        source:
          (ref.prepared === 'automatic' ? 'Automatically prepared' : ref.prepared ? 'Prepared' : 'Known') +
          ' · ' +
          (cls?.name ?? '')
      }
    ]
  })
  const granted = [...sheet.granted].flatMap(([castingId, grants]) =>
    grants.flatMap(({ spellId, origin }) => {
      const casting = resolveCasting(data, { spellId, castingId })
      const spell = casting ?? data.spells.get(spellId)
      const epic = origin?.tree.kind === 'epic-destiny'
      let group: string | number = origin?.tree.name ?? 'Granted spells'
      if (epic || (!origin && casting?.spellLevel === 10)) group = 10
      let source = 'Granted'
      if (epic) source += ' · ' + origin.tree.name
      else if (origin && origin.choice.name !== spell?.name) source += ' by ' + origin.choice.name
      const name = (epic ? origin?.choice.name : spell?.name) ?? origin?.choice.name
      if (!name) return []
      return [{
        key: `granted-${String(castingId)}-${String(spellId)}-${String(origin?.tree.id ?? '')}-${String(origin?.choice.id ?? '')}`,
        group,
        name,
        icon: (epic ? origin?.choice.iconId : spell?.iconId) ?? origin?.choice.iconId ?? spell?.iconId,
        choices: castingChoiceNames(data, spell),
        source
      }]
    })
  )
  const slas = [...sheet.descriptionSLAs.values()].map(({ tree, choice, description }) => ({
    key: 'sla-' + String(choice.id),
    group: tree.kind === 'epic-destiny' ? 10 : tree.name,
    name: choice.name,
    icon: choice.iconId,
    choices: [],
    source: description
  }))
  const byGroup = Map.groupBy(
    [...learned, ...granted, ...slas].sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source)),
    (row) => row.group
  )
  const groups = [...byGroup].sort(([a], [b]) => {
    if (typeof a === 'number') return typeof b === 'number' ? a - b : -1
    return typeof b === 'number' ? 1 : a.localeCompare(b)
  })
  return (
    <Paper withBorder component='section' aria-label='Learned and granted spells' className={styles.panel}>
      <Title order={3} size='h5' className={styles.panelTitle}>
        Learned and granted spells
      </Title>
      {slots.length > 0 && (
        <div className={styles.panelBody}>
          {slots.map(({ cls, level, counts, label }) => (
            <Text size='sm' key={cls.id}>
              {cls.name} {level} {label} · {counts.join(' · ')}
            </Text>
          ))}
        </div>
      )}
      {groups.length ? (
        <Accordion multiple order={4} classNames={{ control: styles.modifierControl, content: styles.modifierContent }}>
          {groups.map(([group, rows]) => {
            let heading = String(group)
            if (typeof group === 'number')
              heading =
                ({ 0: 'Cantrips', 10: 'Epic Spells' } as Record<number, string>)[group] ??
                'Spell level ' + String(group)
            const groupId = encodeURIComponent(String(group))
            return (
              <Accordion.Item key={groupId} value={groupId}>
                <Accordion.Control
                  aria-label={heading + ', ' + String(rows.length) + (rows.length === 1 ? ' spell' : ' spells')}
                >
                  <span className={styles.modifierLabel}>
                    {heading}
                    <Badge size='sm' variant='light' color='gray'>
                      {rows.length}
                    </Badge>
                  </span>
                </Accordion.Control>
                <Accordion.Panel>
                  <ul className={styles.spellList}>
                    {rows.map(({ key, name, icon, choices, source }) => (
                      <li key={key}>
                        <GameIcon id={icon} size={20} />
                        <div>
                          <Text fw={600} size='sm'>
                            {name}
                          </Text>
                          <Text size='xs' c='dimmed'>
                            {source}
                          </Text>
                          {choices.length > 0 && (
                            <Text size='xs' c='dimmed'>
                              Available when cast · {choices.join(' · ')}
                            </Text>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Accordion.Panel>
              </Accordion.Item>
            )
          })}
        </Accordion>
      ) : (
        <Text size='sm' c='dimmed' className={styles.panelBody}>
          No spells in this build yet.
        </Text>
      )}
    </Paper>
  )
}
