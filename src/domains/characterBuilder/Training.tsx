import { keyedEntries } from '../../shared/ui/keyedEntries'
import { ActionIcon, Button, Group, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import {
  IconBook2,
  IconChecks,
  IconMinus,
  IconPlus,
  IconSearch,
  IconSword,
  IconTrash,
  IconTrendingUp
} from '@tabler/icons-react'
import { useState, type ReactElement, type ReactNode } from 'react'
import { castingChoiceNames, resolveCasting, type Catalog, type Feature, type Named } from './catalog'
import { abilities, type Build, type Decision, type Level, type Slot } from './model'
import { featVariant, skillScore, skillTraining, type Sheet } from './sheet'
import { Picker } from './controls'
import { BuilderInfoModal } from './BuilderInfoModal'
import { BuilderTooltip } from './BuilderTooltip'
import { TooltipHeader } from './TooltipHeader'
import { GameIcon } from './artwork'
import styles from './builder.module.css'

function TrainingTooltip({
  entry,
  subtitle,
  fallback,
  footer,
  choices,
  children
}: Readonly<{
  entry: Named & { description?: string }
  subtitle: string
  fallback: ReactNode
  footer?: string
  choices?: string[]
  children: ReactElement
}>) {
  return (
    <BuilderTooltip
      rich
      label={
        <>
          <TooltipHeader title={entry.name} subtitle={subtitle} icon={entry.iconId} fallback={fallback} />
          <div className={styles.tipBody}>
            <div className={styles.tooltipChoice} style={{ whiteSpace: 'pre-line' }}>
              {(entry.description ?? '').trim() || 'Description unavailable.'}
              {!!choices?.length && (
                <div className={styles.requirements}>
                  <strong>Available when cast</strong>
                  {choices.join(' · ')}
                </div>
              )}
            </div>
          </div>
          {footer && (
            <div className={styles.tipFooter}>
              <strong>{footer}</strong>
            </div>
          )}
        </>
      }
    >
      {children}
    </BuilderTooltip>
  )
}

function Panel({ name, icon, children }: Readonly<{ name: string; icon: ReactNode; children: ReactNode }>) {
  return (
    <Paper component='section' aria-label={name} withBorder className={styles.panel}>
      <div className={styles.panelTitle}>
        {icon}
        <Title order={3} size='h5'>
          {name}
        </Title>
      </div>
      <div className={styles.panelBody}>{children}</div>
    </Paper>
  )
}

function SelectedChoice({
  name,
  icon,
  detail,
  issue,
  remove
}: Readonly<{
  name: string
  icon?: number
  detail?: string
  issue?: string
  remove: () => void
}>) {
  return (
    <Group gap='xs' wrap='nowrap' align='center'>
      <GameIcon id={icon} size={23} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Text size='sm' fw={600}>
          {name}
        </Text>
        {detail && (
          <Text size='xs' c='dimmed'>
            {detail}
          </Text>
        )}
        {issue && (
          <Text size='xs' c='red'>
            {issue}
          </Text>
        )}
      </div>
      <BuilderTooltip label={'Remove ' + name}>
        <ActionIcon size='sm' variant='subtle' aria-label={'Remove ' + name} onClick={remove}>
          <IconTrash size={15} />
        </ActionIcon>
      </BuilderTooltip>
    </Group>
  )
}

function Feats({
  s,
  data,
  level,
  patch,
  add
}: Readonly<{
  s: Sheet
  data: Catalog
  level: Level
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}>) {
  const [slot, setSlot] = useState<Slot>('General')
  const [search, setSearch] = useState('')
  const selected = level.decisions.flatMap((decision, index) => (decision.kind === 'feat' ? [{ decision, index }] : []))
  const slots = [...s.featOptions.keys()]
  const current = s.featOptions.has(slot) ? slot : slots[0]
  const query = search.trim().toLowerCase()
  const names = new Map<string, number>()
  const categories = new Map<string, Feature[]>()
  const feats = (s.featOptions.get(current) ?? []).toSorted((a, b) => a.name.localeCompare(b.name))
  for (const feat of feats) {
    const category = feat.category === 'Skill' ? 'Skills' : (feat.category ?? 'Other')
    if (!feat.name.toLowerCase().includes(query) && !category.toLowerCase().includes(query)) continue
    names.set(feat.name, (names.get(feat.name) ?? 0) + 1)
    const group = categories.get(current === 'General' ? category : '') ?? []
    group.push(feat)
    categories.set(current === 'General' ? category : '', group)
  }
  function featRow(feat: Feature) {
    return (
      <TrainingTooltip
        key={feat.id}
        entry={feat}
        subtitle={feat.category === 'Skill' ? 'Skills' : (feat.category ?? 'Feat')}
        fallback={<IconSword size={22} aria-hidden />}
      >
        <button
          type='button'
          className={styles.choiceRow}
          onClick={() => {
            add({ kind: 'feat', id: feat.id, slot: current })
          }}
        >
          <GameIcon id={feat.iconId} size={23} />
          <span>{feat.name}</span>
          {(names.get(feat.name) ?? 0) > 1 ? (
            <small>{featVariant(feat, data)}</small>
          ) : (
            current !== 'General' && <small>{feat.category}</small>
          )}
        </button>
      </TrainingTooltip>
    )
  }
  return (
    <Panel name='Feats' icon={<IconSword size={18} />}>
      {selected.length > 0 && (
        <Stack gap={6} role='group' aria-label='Selected feats'>
          {selected.map(({ decision, index }) => {
            const feat = data.feats.get(decision.id)
            const name = feat?.name ?? 'Unknown feat'
            const issue = s.issues.find((entry) => entry.level === s.level && entry.index === index)
            return (
              <SelectedChoice
                key={index}
                name={name}
                icon={feat?.iconId}
                detail={decision.slot === 'Legendary' ? 'Scion' : decision.slot}
                issue={issue?.reason}
                remove={() => {
                  setSearch('')
                  setSlot(decision.slot)
                  patch({ decisions: level.decisions.filter((_, position) => position !== index) })
                }}
              />
            )
          })}
        </Stack>
      )}
      {slots.length ? (
        <>
          <Group gap={4} aria-label='Available feat slots'>
            {slots.map((v) => (
              <button
                type='button'
                key={v}
                className={styles.filter}
                aria-pressed={v === current}
                onClick={() => {
                  setSlot(v)
                }}
              >
                {v === 'Legendary' ? 'Scion' : v}
              </button>
            ))}
          </Group>
          {['Epic', 'Destiny', 'Legendary'].includes(current) && (
            <Text size='xs' c='dimmed'>
              Choices use the published feat group and prerequisites. The exact roster for this level is unpublished.
            </Text>
          )}
          {s.provisionalSlots.has(current) && (
            <Text size='xs' c='dimmed'>
              The game data lists these feats but does not say how many you can take. You can plan one choice here. It
              will be excluded from verified totals.
            </Text>
          )}
          {slots.includes('General') && slots.includes('Epic') && (
            <Text size='xs' c='dimmed'>
              General and Epic share one feat slot.
            </Text>
          )}
          <TextInput
            aria-label='Search eligible feats'
            placeholder='Search eligible feats'
            leftSection={<IconSearch size={15} />}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value)
            }}
          />
          <div className={styles.choiceList} aria-label='Eligible feats'>
            {[...categories]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([category, options]) =>
                category ? (
                  <details key={category} open={query.length > 0} className={styles.choiceCategory}>
                    <summary>{category}</summary>
                    {options.map(featRow)}
                  </details>
                ) : (
                  options.map(featRow)
                )
              )}
            {!categories.size && (
              <Text size='sm' c='dimmed'>
                No eligible feats match this search.
              </Text>
            )}
          </div>
        </>
      ) : (
        selected.length === 0 && (
          <Text size='sm' c='dimmed'>
            No available feat choices at this level.
          </Text>
        )
      )}
    </Panel>
  )
}

function Skills({
  s,
  data,
  level,
  patch,
  add
}: Readonly<{
  s: Sheet
  data: Catalog
  level: Level
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}>) {
  const [search, setSearch] = useState('')
  const skills = [...data.skills.values()]
    .flatMap((skill) => {
      const training = skillTraining(s, skill, data)
      return training && skill.name.toLowerCase().includes(search.trim().toLowerCase())
        ? [{ skill, ...training, score: skillScore(s, skill) }]
        : []
    })
    .sort((a, b) => b.pointsSpent - a.pointsSpent || b.gain - a.gain || a.skill.name.localeCompare(b.skill.name))
  function refund(id: number) {
    const index = level.decisions.map((d) => d.kind === 'skill' && d.id === id).lastIndexOf(true)
    patch({
      decisions: level.decisions.flatMap((d, i) => {
        if (index !== i || d.kind !== 'skill') return [d]
        return d.points === 1 ? [] : [{ ...d, points: d.points - 1 }]
      })
    })
  }
  return (
    <Panel name='Skills' icon={<IconChecks size={18} />}>
      <Text size='sm' fw={600} aria-live='polite'>
        {s.skillPointsRemaining} of {s.skillPointBudget} skill points remaining this level
      </Text>
      <TextInput
        aria-label='Find skill'
        placeholder='Find skill'
        leftSection={<IconSearch size={15} />}
        value={search}
        onChange={(e) => {
          setSearch(e.currentTarget.value)
        }}
      />
      <div className={styles.choiceList}>
        <table className={styles.skillTable + ' ' + styles.skillTrainingTable}>
          <thead>
            <tr>
              <th>Skill</th>
              <th scope='col'>Rank / cap</th>
              <th scope='col'>Spend</th>
              <th scope='col' className={styles.skillEffectiveTotal}>
                Effective Total
              </th>
            </tr>
          </thead>
          <tbody>
            {skills.map(({ skill, ranks, cap, gain, usable, score }) => (
              <tr key={skill.id}>
                <TrainingTooltip
                  entry={skill}
                  subtitle={'Skill · ' + skill.keyAbility}
                  fallback={<IconChecks size={22} aria-hidden />}
                >
                  <th scope='row' tabIndex={0}>
                    <span>
                      <GameIcon id={skill.iconId} size={20} />
                      {skill.name}
                    </span>
                    <small>
                      +{gain} rank / point
                      {!skill.canUseUntrained && (usable ? ' · Trained only' : ' · Unusable untrained')}
                    </small>
                  </th>
                </TrainingTooltip>
                <td>
                  {ranks} / {cap}
                </td>
                <td>
                  <Group gap={3} wrap='nowrap' justify='center'>
                    <ActionIcon
                      variant='subtle'
                      size='sm'
                      aria-label={'Refund a point from ' + skill.name}
                      disabled={!level.decisions.some((d) => d.kind === 'skill' && d.id === skill.id)}
                      onClick={() => {
                        refund(skill.id)
                      }}
                    >
                      <IconMinus size={14} />
                    </ActionIcon>
                    <ActionIcon
                      variant='light'
                      size='sm'
                      aria-label={'Spend a point on ' + skill.name}
                      disabled={s.skillPointsRemaining === 0 || ranks + gain > cap}
                      onClick={() => {
                        add({ kind: 'skill', id: skill.id, points: 1 })
                      }}
                    >
                      <IconPlus size={14} />
                    </ActionIcon>
                  </Group>
                </td>
                <BuilderTooltip
                  label={
                    <dl className={styles.skillBreakdown}>
                      {keyedEntries(score.breakdown).map(({ value: { name, value }, key }) => (
                        <div key={key}>
                          <dt>{name}</dt>
                          <dd>{value > 0 ? '+' + String(value) : value}</dd>
                        </div>
                      ))}
                    </dl>
                  }
                >
                  <td tabIndex={0}>
                    <strong>{score.total}</strong>
                  </td>
                </BuilderTooltip>
              </tr>
            ))}
          </tbody>
        </table>
        {!skills.length && (
          <Text size='sm' c='dimmed'>
            No matching trainable skills.
          </Text>
        )}
      </div>
    </Panel>
  )
}

function Spells({
  data,
  s,
  level,
  patch,
  add
}: Readonly<{
  data: Catalog
  s: Sheet
  level: Level
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}>) {
  const [search, setSearch] = useState('')
  const selected = level.decisions.flatMap((decision, index) =>
    decision.kind === 'spell' ? [{ decision, index }] : []
  )
  const cls = data.classes.get(s.trainingClass ?? -1)
  const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
  if (!selected.length && !book) return null
  const row = (s.classes.get(cls?.id ?? -1) ?? 0) - 1
  const learned = s.learned.filter((spell) => spell.classId === cls?.id)
  const query = search.trim().toLowerCase()
  const levels = Object.entries(book?.spellsByLevel ?? {})
    .flatMap(([n, refs]) => {
      const tier = Number(n)
      const slots = book?.slotsByClassLevel?.[row]?.[tier]
      const limit = book?.knownSpellsByClassLevel?.[row]?.[tier]
      if (
        slots === undefined ||
        slots < 0 ||
        (limit !== undefined && learned.filter((spell) => spell.spellLevel === tier).length >= limit)
      )
        return []
      const spells = refs.flatMap((ref) => {
        if (learned.some((spell) => spell.castingId === ref.castingId) || s.granted.has(ref.castingId)) return []
        const spell = resolveCasting(data, ref)
        return spell ? [{ ref, spell }] : []
      })
      return spells.length ? [{ tier, spells }] : []
    })
    .sort((a, b) => a.tier - b.tier)
  const matchingLevels = levels
    .map(({ tier, spells }) => ({
      tier,
      spells: spells.filter(({ spell }) => spell.name.toLowerCase().includes(query))
    }))
    .filter(({ spells }) => spells.length > 0)
  return (
    <Panel name='Spellbook' icon={<IconBook2 size={18} />}>
      {selected.length > 0 && (
        <Stack gap={6} role='group' aria-label='Selected spells'>
          {selected.map(({ decision, index }) => {
            const spell = resolveCasting(data, decision) ?? data.spells.get(decision.spellId)
            const issue = s.issues.find((entry) => entry.level === s.level && entry.index === index)
            const learnedSpell = learned.find((entry) => entry.castingId === decision.castingId)
            return (
              <SelectedChoice
                key={index}
                name={spell?.name ?? 'Unknown spell'}
                icon={spell?.iconId}
                detail={learnedSpell ? spellLevelLabel(learnedSpell.spellLevel) : undefined}
                issue={issue?.reason}
                remove={() => {
                  setSearch('')
                  patch({ decisions: level.decisions.filter((_, position) => position !== index) })
                }}
              />
            )
          })}
        </Stack>
      )}
      {levels.length > 0 && (
        <>
          <TextInput
            aria-label='Search spells'
            placeholder={'Search ' + (cls?.name ?? '') + ' spells'}
            leftSection={<IconSearch size={15} />}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value)
            }}
          />
          <div className={styles.choiceList} aria-label='Available spells'>
            {matchingLevels.map(({ tier, spells }) => (
              <details key={tier} open={query.length > 0 || levels.length === 1} className={styles.choiceCategory}>
                <summary>{tier === 0 ? 'Cantrips' : spellLevelLabel(tier)}</summary>
                {spells.map(({ ref, spell }) => (
                  <TrainingTooltip
                    key={ref.castingId}
                    entry={spell}
                    subtitle={(cls?.name ?? '') + ' · ' + spellLevelLabel(tier)}
                    fallback={<IconBook2 size={22} aria-hidden />}
                    choices={castingChoiceNames(data, spell)}
                    footer={
                      spell.cooldownSeconds === undefined
                        ? undefined
                        : 'Cooldown · ' + String(spell.cooldownSeconds) + ' s'
                    }
                  >
                    <button
                      className={styles.choiceRow}
                      type='button'
                      onClick={() => {
                        add({ kind: 'spell', ...ref })
                      }}
                    >
                      <GameIcon id={spell.iconId} size={23} />
                      <span>{spell.name}</span>
                    </button>
                  </TrainingTooltip>
                ))}
              </details>
            ))}
            {matchingLevels.length === 0 && (
              <Text size='sm' c='dimmed'>
                No available spells match this search.
              </Text>
            )}
          </div>
        </>
      )}
      {levels.length === 0 && selected.length === 0 && (
        <Text size='sm' c='dimmed'>
          No spells available for this selection.
        </Text>
      )}
      {book && (
        <Text size='xs' c='dimmed'>
          Slots by spell level · {book.slotsByClassLevel?.[row]?.map((v) => (v < 0 ? '—' : v)).join(' / ')}
        </Text>
      )}
      {book?.knownSpellsByClassLevel && (
        <Text size='xs' c='dimmed'>
          Known limits · {book.knownSpellsByClassLevel[row]?.map((v) => (v < 0 ? '—' : v)).join(' / ')}
        </Text>
      )}
    </Panel>
  )
}

function spellLevelLabel(level: number) {
  return level === 0 ? 'Cantrip' : 'Spell level ' + String(level)
}

export function Training({
  data,
  build,
  s,
  level,
  fillClass,
  patch,
  add
}: Readonly<{
  data: Catalog
  build: Build
  s: Sheet
  level: Level
  fillClass: (id: number) => void
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}>) {
  const iconic = data.classes.get(build.iconicId ?? -1)
  const cls = data.classes.get((s.level === 1 ? iconic?.startingClassId : undefined) ?? level.classId ?? -1)
  const heroic = s.level <= 20
  const canTrain = !heroic || s.trainingClass !== null
  const abilityIncreases = level.decisions.flatMap((decision, index) =>
    decision.kind === 'ability' ? [{ ability: decision.ability, index }] : []
  )
  const canIncreaseAbility = canTrain && s.abilityAvailable
  const classes =
    cls && !s.classOptions.some((c) => c.id === cls.id)
      ? [{ ...cls, disabled: true }, ...s.classOptions]
      : s.classOptions
  const [grantInfo, setGrantInfo] = useState<Feature>()
  const grants = [...s.automatic].filter(([, levels]) => levels.includes(s.level))
  return (
    <Stack gap='sm'>
      {heroic && (
        <div className={styles.classBar}>
          <Picker
            label='Class trained this level'
            items={[
              { group: 'Standard Classes', items: classes.filter((c) => c.kind === 'standard') },
              { group: 'Archetypes', items: classes.filter((c) => c.kind === 'archetype') }
            ].filter((group) => group.items.length > 0)}
            id={cls?.id ?? null}
            disabled={s.level === 1 && !!iconic}
            onPick={(id) => {
              patch({ classId: id })
            }}
          />
          {cls && !s.trainingClass && (
            <Text size='sm' c='red'>
              {s.issues.find((v) => v.level === s.level && v.index === -1)?.reason}
            </Text>
          )}
          {s.trainingClass && cls && build.levels.slice(s.level, 20).some((l) => l.classId === null) && (
            <Button
              variant='subtle'
              size='compact-xs'
              onClick={() => {
                fillClass(cls.id)
              }}
            >
              Use {cls.name} for remaining unassigned heroic levels
            </Button>
          )}
        </div>
      )}
      {grants.length > 0 && (
        <section className={styles.levelGrants} aria-label='Automatically granted feats'>
          <Text size='sm' fw={650}>
            Granted at level {s.level}
          </Text>
          <ul>
            {grants.map(([id]) => {
              const f = data.feats.get(id)
              if (!f) return <li key={id}>{id}</li>
              return (
                <li key={id}>
                  <TrainingTooltip entry={f} subtitle='Granted feat' fallback={<IconSword size={22} aria-hidden />}>
                    <button
                      type='button'
                      aria-haspopup='dialog'
                      onClick={() => {
                        setGrantInfo(f)
                      }}
                    >
                      <GameIcon id={f.iconId} size={17} />
                      {f.name}
                    </button>
                  </TrainingTooltip>
                </li>
              )
            })}
          </ul>
          <BuilderInfoModal
            title={grantInfo?.name}
            context='Granted feat'
            art={<GameIcon id={grantInfo?.iconId} size={32} />}
            close={() => {
              setGrantInfo(undefined)
            }}
            closeLabel='Close feat details'
          >
            <Text size='sm' style={{ whiteSpace: 'pre-line' }}>
              {(grantInfo?.description ?? '').trim() || 'Description unavailable.'}
            </Text>
          </BuilderInfoModal>
        </section>
      )}
      {!canTrain && (
        <Text size='sm' c='dimmed'>
          Choose an eligible class to see training choices.
        </Text>
      )}
      {(canTrain ||
        abilityIncreases.length > 0 ||
        level.decisions.some((decision) => decision.kind === 'feat' || decision.kind === 'spell')) && (
        <div className={styles.trainingGrid}>
          <Feats data={data} s={s} level={level} patch={patch} add={add} />
          {heroic && canTrain && <Skills data={data} s={s} level={level} patch={patch} add={add} />}
          <Spells data={data} s={s} level={level} patch={patch} add={add} />
          {(canIncreaseAbility || abilityIncreases.length > 0) && (
            <Panel name='Ability increase' icon={<IconTrendingUp size={18} />}>
              {abilityIncreases.map(({ ability, index }) => (
                <SelectedChoice
                  key={index}
                  name={ability + ' +1'}
                  issue={s.issues.find((entry) => entry.level === s.level && entry.index === index)?.reason}
                  remove={() => {
                    patch({ decisions: level.decisions.filter((_, position) => position !== index) })
                  }}
                />
              ))}
              {canIncreaseAbility && (
                <>
                  <Text size='sm'>Choose one ability to increase by 1.</Text>
                  <div className={styles.abilityChoices}>
                    {abilities.map((ability) => (
                      <button
                        type='button'
                        key={ability}
                        className={styles.choiceRow}
                        onClick={() => {
                          add({ kind: 'ability', ability })
                        }}
                      >
                        <span>{ability}</span>
                        <strong>
                          {s.stats[ability]} → {s.stats[ability] + 1}
                        </strong>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </Panel>
          )}
        </div>
      )}
    </Stack>
  )
}
