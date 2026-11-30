import { ActionIcon, Button, Group, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import {
  IconBook2,
  IconChecks,
  IconMinus,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconSword,
  IconTrendingUp
} from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'
import { resolveCasting, type Catalog, type Feature } from './catalog'
import { abilities, type Build, type Decision, type Level, type Slot } from './model'
import { featVariant, skillTraining, type Sheet } from './sheet'
import { Picker } from './controls'
import { GameIcon } from './artwork'
import styles from './builder.module.css'

function Panel({ name, icon, children }: { name: string; icon: ReactNode; children: ReactNode }) {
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

function Feats({ s, data, add }: { s: Sheet; data: Catalog; add: (d: Decision) => void }) {
  const [slot, setSlot] = useState<Slot>('General')
  const [search, setSearch] = useState('')
  const [selected, select] = useState('')
  const slots = [...s.featOptions.keys()]
  const current = s.featOptions.has(slot) ? slot : slots[0]
  const groups = new Map<string, Feature[]>()
  for (const f of s.featOptions.get(current) ?? []) {
    if (!f.name.toLowerCase().includes(search.trim().toLowerCase())) continue
    const variants = groups.get(f.name) ?? []
    variants.push(f)
    groups.set(f.name, variants)
  }
  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b))
  return (
    <Panel name='Feats' icon={<IconSword size={18} />}>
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
                  select('')
                }}
              >
                {v}
              </button>
            ))}
          </Group>
          {s.provisionalSlots.has(current) && (
            <Text size='xs' c='dimmed'>
              The game lists these choices. The award count is unpublished, so the first pick is provisional.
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
            {names.map((name) => {
              const variants = groups.get(name) ?? []
              const expanded = selected === name
              return (
                <div key={name}>
                  <button
                    type='button'
                    className={styles.choiceRow}
                    aria-expanded={expanded}
                    onClick={() => {
                      select(expanded ? '' : name)
                    }}
                  >
                    <GameIcon id={variants[0].iconId} size={23} />
                    <span>{name}</span>
                    <small>{variants.length > 1 ? String(variants.length) + ' variants' : variants[0].category}</small>
                  </button>
                  {expanded &&
                    variants.map((f) => (
                      <div className={styles.inspector} key={f.id}>
                        {variants.length > 1 && (
                          <Text size='sm' fw={650}>
                            {featVariant(f, data)}
                          </Text>
                        )}
                        <Text size='sm'>{f.description}</Text>
                        <Button
                          size='compact-sm'
                          variant='light'
                          onClick={() => {
                            add({ kind: 'feat', id: f.id, slot: current })
                            select('')
                          }}
                        >
                          Train {f.name}
                        </Button>
                      </div>
                    ))}
                </div>
              )
            })}
            {!names.length && (
              <Text size='sm' c='dimmed'>
                No eligible feats match this search.
              </Text>
            )}
          </div>
        </>
      ) : (
        <Text size='sm' c='dimmed'>
          No available feat choices at this level.
        </Text>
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
}: {
  s: Sheet
  data: Catalog
  level: Level
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}) {
  const [search, setSearch] = useState('')
  const skills = [...data.skills.values()]
    .flatMap((skill) => {
      const training = skillTraining(s, skill, data)
      return training && skill.name.toLowerCase().includes(search.trim().toLowerCase()) ? [{ skill, ...training }] : []
    })
    .sort((a, b) => b.gain - a.gain || a.skill.name.localeCompare(b.skill.name))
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
        <table className={styles.skillTable}>
          <thead>
            <tr>
              <th>Skill</th>
              <th>Rank / cap</th>
              <th>Spend</th>
            </tr>
          </thead>
          <tbody>
            {skills.map(({ skill, ranks, cap, gain }) => (
              <tr key={skill.id}>
                <th scope='row' title={skill.description}>
                  <span>
                    <GameIcon id={skill.iconId} size={20} />
                    {skill.name}
                  </span>
                  <small>+{gain} rank / point</small>
                </th>
                <td>
                  {ranks} / {cap}
                </td>
                <td>
                  <Group gap={3} wrap='nowrap' justify='flex-end'>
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
                      disabled={ranks + gain > cap}
                      onClick={() => {
                        add({ kind: 'skill', id: skill.id, points: 1 })
                      }}
                    >
                      <IconPlus size={14} />
                    </ActionIcon>
                  </Group>
                </td>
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
      <Text size='xs' c='dimmed'>
        Each click spends one skill point. The total budget is unpublished.
      </Text>
    </Panel>
  )
}

function Spells({ data, s, add }: { data: Catalog; s: Sheet; add: (d: Decision) => void }) {
  const [search, setSearch] = useState('')
  const [casting, setCasting] = useState<number | null>(null)
  const [option, setOption] = useState<number | null>(null)
  const cls = data.classes.get(s.trainingClass ?? -1)
  const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
  if (!cls || !book) return null
  const row = (s.classes.get(cls.id) ?? 0) - 1
  const learned = s.learned.filter((v) => v.classId === cls.id)
  const roster = Object.entries(book.spellsByLevel).flatMap(([n, refs]) => {
    const tier = Number(n)
    const slots = book.slotsByClassLevel?.[row]?.[tier]
    const limit = book.knownSpellsByClassLevel?.[row]?.[tier]
    if (
      slots === undefined ||
      slots < 0 ||
      (limit !== undefined && learned.filter((v) => v.spellLevel === tier).length >= limit)
    )
      return []
    return refs.flatMap((ref) => {
      if (learned.some((v) => v.castingId === ref.castingId) || s.granted.has(ref.castingId)) return []
      const spell = resolveCasting(data, ref)
      return spell?.name.toLowerCase().includes(search.trim().toLowerCase()) ? [{ ref, spell, tier }] : []
    })
  })
  return (
    <Panel name='Spellbook' icon={<IconBook2 size={18} />}>
      <TextInput
        aria-label='Search spells'
        placeholder={'Search ' + cls.name + ' spells'}
        leftSection={<IconSearch size={15} />}
        value={search}
        onChange={(e) => {
          setSearch(e.currentTarget.value)
        }}
      />
      <div className={styles.choiceList}>
        {roster.map(({ ref, spell, tier }) => (
          <div key={ref.castingId}>
            <button
              className={styles.choiceRow}
              type='button'
              aria-expanded={casting === ref.castingId}
              onClick={() => {
                setCasting(casting === ref.castingId ? null : ref.castingId)
                setOption(null)
              }}
            >
              <GameIcon id={spell.iconId} size={23} />
              <span>{spell.name}</span>
              <small>Spell {tier}</small>
            </button>
            {ref.castingId === casting && (
              <div className={styles.inspector}>
                <Text size='sm'>{spell.description}</Text>
                <Text size='xs' c='dimmed'>
                  Cooldown {spell.cooldownSeconds ?? 'unpublished'} s
                </Text>
                {!!spell.castingChoices?.length && (
                  <Picker
                    label='Casting choice'
                    id={option}
                    onPick={setOption}
                    items={spell.castingChoices.map((v) => ({
                      id: v.castingId,
                      name: data.spells.get(v.spellId)?.name ?? String(v.spellId)
                    }))}
                  />
                )}
                <Button
                  size='compact-sm'
                  variant='light'
                  onClick={() => {
                    add({ kind: 'spell', ...ref, option: spell.castingChoices?.find((v) => v.castingId === option) })
                    setCasting(null)
                  }}
                >
                  Learn {spell.name}
                </Button>
              </div>
            )}
          </div>
        ))}
        {!roster.length && (
          <Text size='sm' c='dimmed'>
            No spells available for this selection.
          </Text>
        )}
      </div>
      <Text size='xs' c='dimmed'>
        Slots by spell level · {book.slotsByClassLevel?.[row]?.map((v) => (v < 0 ? '—' : v)).join(' / ')}
      </Text>
      {book.knownSpellsByClassLevel && (
        <Text size='xs' c='dimmed'>
          Known limits · {book.knownSpellsByClassLevel[row]?.map((v) => (v < 0 ? '—' : v)).join(' / ')}
        </Text>
      )}
    </Panel>
  )
}

export function Training({
  data,
  build,
  s,
  level,
  fillClass,
  patch,
  add
}: {
  data: Catalog
  build: Build
  s: Sheet
  level: Level
  fillClass: (id: number) => void
  patch: (p: Partial<Level>) => void
  add: (d: Decision) => void
}) {
  const iconic = data.classes.get(build.iconicId ?? -1)
  const cls = data.classes.get((s.level === 1 ? iconic?.startingClassId : undefined) ?? level.classId ?? -1)
  const heroic = s.level <= 20
  const grants = [...s.automatic].filter(([, levels]) => levels.includes(s.level))
  return (
    <Stack gap='sm'>
      {heroic && (
        <div className={styles.classBar}>
          <Picker
            label='Class trained this level'
            items={cls && !s.classOptions.some((c) => c.id === cls.id) ? [cls, ...s.classOptions] : s.classOptions}
            id={cls?.id ?? null}
            disabled={s.level === 1 && !!iconic}
            onPick={(id) => {
              patch({ classId: id })
            }}
          />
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
              return (
                <li key={id} title={f?.description}>
                  <GameIcon id={f?.iconId} size={17} />
                  {f?.name ?? String(id)}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {heroic && !s.trainingClass ? (
        <Text size='sm' c='dimmed'>
          Choose an eligible class to see training choices.
        </Text>
      ) : (
        <div className={styles.trainingGrid}>
          <Feats data={data} s={s} add={add} />
          {heroic && <Skills data={data} s={s} level={level} patch={patch} add={add} />}
          <Spells data={data} s={s} add={add} />
          {s.abilityAvailable && (
            <Panel name='Ability increase' icon={<IconTrendingUp size={18} />}>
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
            </Panel>
          )}
          {!heroic && !s.featOptions.size && !s.abilityAvailable && (
            <Panel name='Level progression' icon={<IconSparkles size={18} />}>
              <Text size='sm'>
                Skill ranks carry forward from level 20. Open Epic Destinies to plan Destiny Point purchases.
              </Text>
            </Panel>
          )}
        </div>
      )}
    </Stack>
  )
}
