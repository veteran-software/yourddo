import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Container,
  FileButton,
  Group,
  Modal,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Title
} from '@mantine/core'
import {
  IconBook2,
  IconBooks,
  IconGift,
  IconHistory,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconGitBranch,
  IconPlus,
  IconListCheck,
  IconRotateClockwise2,
  IconStars,
  IconShield,
  IconSettings,
  IconTrash,
  IconUpload,
  IconUser
} from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import WorkspaceLayout from '../../shared/layout/WorkspaceLayout'
import { createCraftingCatalog } from '../../shared/layout/craftingSession'
import { downloadTextFile } from '../../shared/serialization/browser'
import { castingChoiceNames, loadCharacterCatalog, resolveCasting, type Catalog } from './catalog'
import { BuilderTooltip } from './BuilderTooltip'
import { CharacterIcons, type CharacterArtwork } from './iconContext'
import { GameIcon } from './artwork'
import { AccountBonuses, BuildSettings, Tomes } from './BuildSetupTools'
import { PastLives } from './PastLives'
import { Creation } from './Creation'
import { Training } from './Training'
import { TreeWorkspace, type EnhancementGroup } from './TreeWorkspace'
import { abilities, newBuild, parseBuild, type Build, type TreeSelection, type Decision, type Level } from './model'
import { calculate, plannedDestinies, rankPurchase, refundTree, removalBlocker, treeProblem, type Sheet } from './sheet'
import styles from './builder.module.css'

import { useBuildLibrary } from './library'
const useCatalog = createCraftingCatalog(loadCharacterCatalog)
const decisionGroupLabels = {
  ability: 'Ability Increases',
  skill: 'Skills',
  feat: 'Feats',
  spell: 'Spells',
  rank: 'Enhancements',
  slotTree: 'Epic Destinies',
  tome: 'Tomes',
  toggle: 'Stances and Toggles'
} satisfies Record<Decision['kind'], string>

function label(d: Decision, data: Catalog) {
  switch (d.kind) {
    case 'ability':
      return d.ability + ' +1'
    case 'tome':
      return d.ability + ' tome +' + String(d.bonus)
    case 'skill':
      return (data.skills.get(d.id)?.name ?? String(d.id)) + ' · ' + String(d.points) + ' skill points'
    case 'feat':
      return (data.feats.get(d.id)?.name ?? String(d.id)) + ' · ' + d.slot
    case 'spell':
      return 'Spell: ' + (data.spells.get(d.spellId)?.name ?? 'Unknown spell')
    case 'slotTree':
      return 'Slot ' + (data.treeIndex.get(d.tree)?.name ?? String(d.tree))
    case 'rank': {
      const node = data.trees.get(d.tree)?.nodes.find((n) => n.location === d.location)
      return (
        (node?.ranks.find((r) => r.rank === d.rank)?.choices.find((c) => c.id === d.choice)?.name ?? String(d.choice)) +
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
          String(d.id))
      )
  }
}
function SheetSpell({ title, icon, choices }: { title: string; icon?: number; choices: string[] }) {
  return (
    <div>
      <Text size='sm'>
        <GameIcon id={icon} size={18} /> {title}
      </Text>
      {choices.length > 0 && (
        <Text size='xs' c='dimmed'>
          Available when cast · {choices.join(' · ')}
        </Text>
      )}
    </div>
  )
}

function Details({ s, data, add }: { s: Sheet; data: Catalog; add: (d: Decision) => void }) {
  return (
    <div className={styles.panelGrid}>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Calculated modifiers
        </Title>
        <div className={styles.panelBody}>
          {[...s.totals]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, value]) => (
              <Group key={name} justify='space-between'>
                <Text size='sm'>{name}</Text>
                <strong>
                  {value}
                  {s.activeChanges.has(name) && (
                    <Text size='xs' c='dimmed'>
                      Active adjustment {s.activeChanges.get(name)}
                    </Text>
                  )}
                </strong>
              </Group>
            ))}
          {!s.totals.size && <Text size='sm'>No numeric modifiers at this level.</Text>}
        </div>
      </Paper>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Skill ranks and tome bonuses
        </Title>
        <div className={styles.panelBody}>
          {s.skills.size === 0 && s.skillTomes.size === 0 && (
            <Text size='sm' c='dimmed'>
              No ranks trained yet.
            </Text>
          )}
          {[...new Set([...s.skills.keys(), ...s.skillTomes.keys()])].map((id) => (
            <Text key={id}>
              {data.skills.get(id)?.name} · {s.skills.get(id) ?? 0} ranks
              {s.skillTomes.has(id) ? ' · Tome +' + String(s.skillTomes.get(id)) : ''}
            </Text>
          ))}
        </div>
      </Paper>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Learned and granted spells
        </Title>
        <div className={styles.panelBody}>
          {[...s.classes].map(([id, level]) => {
            const cls = data.classes.get(id)
            const slots = data.books.get(cls?.spellcasting?.spellbookFile ?? '')?.slotsByClassLevel?.[level - 1]
            return (
              slots && (
                <Text size='sm' key={id}>
                  {cls?.name} {level} slots by spell level (0–{slots.length - 1}) ·{' '}
                  {slots.map((n) => (n < 0 ? '—' : n)).join(' / ')}
                </Text>
              )
            )
          })}
          {!s.learned.length && !s.granted.size && (
            <Text size='sm' c='dimmed'>
              No spells at this level.
            </Text>
          )}
          {s.learned.map((v) => {
            const spell = resolveCasting(data, v)
            return (
              <SheetSpell
                key={String(v.classId) + '-' + String(v.castingId)}
                title={
                  'Learned · ' +
                  (data.classes.get(v.classId)?.name ?? 'Unknown class') +
                  ' · ' +
                  (spell?.name ?? 'Unknown spell')
                }
                icon={spell?.iconId}
                choices={castingChoiceNames(data, spell)}
              />
            )
          })}
          {[...s.granted].map(([castingId, spellId]) => {
            const spell = resolveCasting(data, { spellId, castingId }) ?? data.spells.get(spellId)
            return (
              <SheetSpell
                key={castingId}
                title={'Granted · ' + (spell?.name ?? 'Unknown spell')}
                icon={spell?.iconId}
                choices={castingChoiceNames(data, spell)}
              />
            )
          })}
        </div>
      </Paper>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Feats, abilities and stances
        </Title>
        <div className={styles.panelBody}>
          <Stack gap='sm'>
            {[...s.sources].map(([id, { feature: f, count }]) => (
              <details key={id}>
                <summary>
                  <GameIcon id={f.iconId} size={18} /> {f.name} {count > 1 ? '×' + String(count) : ''}{' '}
                  {s.automatic.has(id) ? '· Granted at level ' + (s.automatic.get(id) ?? []).join(', ') : ''}
                </summary>
                <Text size='sm'>{f.description}</Text>
                {f.abilityType && <Badge>{f.abilityType}</Badge>}
                {(f.toggleStatId !== undefined || f.abilityType === 'destinyMantle') && (
                  <Button
                    size='compact-xs'
                    variant='light'
                    onClick={() => {
                      add({ kind: 'toggle', id, active: !s.active.has(id) })
                    }}
                  >
                    {s.active.has(id) ? 'Deactivate' : 'Activate'} {f.name}
                  </Button>
                )}
                {f.conditionalEffects?.map((group, i) => (
                  <div key={i}>
                    <Text size='xs' fw={600}>
                      Conditional effect{group.scope ? ' · ' + group.scope : ''}
                    </Text>
                    {group.effects?.map((effect, j) => (
                      <Text size='xs' key={j}>
                        {effect.description ?? effect.displayName}
                      </Text>
                    ))}
                  </div>
                ))}
                {f.effects?.map((e, i) => (
                  <Text size='xs' key={i}>
                    {e.activation} · {e.description ?? e.displayName}
                    {e.procs?.length ? ' · Conditional proc' : ''}
                  </Text>
                ))}
              </details>
            ))}
          </Stack>
        </div>
      </Paper>
      <Paper withBorder component='section' className={styles.panel}>
        <Title order={3} size='h5' className={styles.panelTitle}>
          Calculation coverage
        </Title>
        <div className={styles.panelBody}>
          <Stack gap={4}>
            <Text size='sm'>
              Some class and racial feat award counts and spell learning without a known-spell table are unpublished.
              Projected choices are labeled. Equipment and armor penalties are outside these purchased ranks.
            </Text>
            {[...s.coverage].map((t) => (
              <Text size='xs' key={t}>
                {t}
              </Text>
            ))}
          </Stack>
        </div>
      </Paper>
    </div>
  )
}
export default function CharacterBuilderPage() {
  const load = useCatalog()
  const [artwork, setArtwork] = useState<CharacterArtwork>(),
    [artStatus, setArtStatus] = useState('')
  const [data, setData] = useState<Catalog>(),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0)
  const { build, save, create, open, library, notice, setNotice } = useBuildLibrary()
  const [blocked, setBlocked] = useState<{ target: HTMLElement; message: string } | null>(null)
  useEffect(() => {
    if (!blocked) return
    const dismiss = () => {
      setBlocked(null)
    }
    const { target } = blocked
    target.addEventListener('pointerleave', dismiss)
    target.addEventListener('blur', dismiss)
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('keydown', dismiss, true)
    return () => {
      target.removeEventListener('pointerleave', dismiss)
      target.removeEventListener('blur', dismiss)
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('keydown', dismiss, true)
    }
  }, [blocked])
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [resetId, setResetId] = useState<number | null>(null)
  const [verifiedOnly, setVerifiedOnly] = useState(false)
  const [selected, setSelected] = useState(1),
    [requestedTab, setTab] = useState<string | null>('creation'),
    [group, setGroup] = useState<EnhancementGroup>('race')
  useEffect(() => {
    let live = true
    void load()
      .then((c) => {
        if (live) {
          setData(c)
          setError('')
        }
      })
      .catch(() => {
        if (live) setError('Could not load the character package from the CDN.')
      })
    return () => {
      live = false
    }
  }, [load, attempt])
  const loadArt = data?.loadArtwork
  useEffect(() => {
    if (!loadArt) return
    let live = true
    setArtStatus('Loading icons…')
    void loadArt()
      .then((icons) => {
        if (live) {
          setArtwork(icons)
          setArtStatus('')
        }
      })
      .catch(() => {
        if (live) setArtStatus('Game icons unavailable')
      })
    return () => {
      live = false
    }
  }, [loadArt])
  const index = Math.min(build.levels.length, selected) - 1,
    level = build.levels[index]
  const heroic = index < 20
  const destinyUnlockLevel = data?.destinyRules.fateBonusesMinimumCharacterLevel ?? 20
  const destiniesAvailable = index + 1 >= destinyUnlockLevel
  const treeTabs = (
    [
      ['enhancements', 'Enhancements', IconGitBranch],
      ['destinies', 'Epic Destinies', IconStars]
    ] as const
  ).filter(([value]) => (value === 'enhancements' ? heroic : destiniesAvailable))
  const tab =
    requestedTab === 'enhancements' && !heroic
      ? 'destinies'
      : requestedTab === 'destinies' && !destiniesAvailable
        ? 'enhancements'
        : requestedTab
  const treeTab = tab === 'enhancements' || tab === 'destinies'
  const training = useMemo(
    () => (data ? calculate(build, data, index + 1, false, tab === 'training') : null),
    [build, data, index, tab]
  )
  const kind = tab === 'destinies' ? 'epic-destiny' : group
  const full = useMemo(
    () => (data ? calculate(build, data, undefined, false, false, { levelProgress: true }) : null),
    [data, build]
  )
  const visible = useMemo(() => {
    if (!treeTab || !data || !training || !full) return []
    if (kind === 'epic-destiny') {
      const selectedIds = plannedDestinies(build, data, full.slotted)
      return selectedIds.flatMap((id) => {
        const tree = data.treeIndex.get(id)
        return tree ? [tree] : []
      })
    }
    if (kind === 'class') {
      return training.classTrees.flatMap((id) => {
        const tree = data.treeIndex.get(id)
        return tree ? [tree] : []
      })
    }
    const raceId = data.classes.get(build.iconicId ?? -1)?.raceId ?? build.raceId ?? undefined
    return [...data.treeIndex.values()].filter((t) => {
      if (t.kind !== kind) return false
      return !treeProblem(data.trees.get(t.id) ?? t, training, build, raceId, data)
    })
  }, [treeTab, data, training, full, build, kind])
  const treeOptions = useMemo(
    () =>
      treeTab && (kind === 'class' || kind === 'universal') && data && training
        ? [...data.treeIndex.values()].filter(
            (tree) =>
              tree.kind === kind && (kind === 'universal' || tree.classIds?.some((id) => training.classes.has(id)))
          )
        : [],
    [treeTab, kind, data, training]
  )
  const needed = useMemo(
    () => [
      ...new Set([
        ...visible.map((t) => t.id),
        ...treeOptions.map((t) => t.id),
        ...build.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : [])))
      ])
    ],
    [visible, treeOptions, build.levels]
  )
  useEffect(() => {
    if (!data) return
    const missing = needed.filter((id) => data.treeIndex.has(id) && !data.trees.has(id))
    if (!missing.length) return
    let live = true
    void Promise.all(missing.map((id) => data.loadTree(id)))
      .then((records) => {
        if (live) setData({ ...data, trees: new Map([...data.trees, ...records.map((t) => [t.id, t] as const)]) })
      })
      .catch(() => {
        if (live) setError('Could not load tree data. Your build is saved separately.')
      })
    return () => {
      live = false
    }
  }, [needed, data, attempt])
  const sheet = useMemo(
    () => (data && verifiedOnly ? calculate(build, data, index + 1, true) : training),
    [build, data, index, verifiedOnly, training]
  )
  const patch = (p: Partial<Level>, classTrees = build.classTrees) => {
    save({ ...build, classTrees, levels: build.levels.map((l, i) => (i === index ? { ...l, ...p } : l)) })
  }
  const add = (d: Decision) => {
    if (d.kind === 'rank' && (!training || !data || typeof rankPurchase(d, training, build, data) === 'string')) return
    const classTrees =
      d.kind === 'rank' && data?.treeIndex.get(d.tree)?.kind === 'class' ? training?.classTrees : build.classTrees
    patch({ decisions: [...level.decisions, d] }, classTrees)
  }
  function refundProblem(next: Build) {
    if (!data || !full || needed.some((id) => data.treeIndex.has(id) && !data.trees.has(id)))
      return 'The planner needs the saved tree records to check dependent ranks.'
    const blocker = removalBlocker(next, build, full, data)
    if (blocker) {
      const d = blocker.decision
      if (d.kind === 'rank') {
        const node = data.trees.get(d.tree)?.nodes.find((n) => n.location === d.location)
        return (
          'Refund ' +
          (node?.name ?? String(d.choice)) +
          ' rank ' +
          String(d.rank) +
          ' at level ' +
          String(blocker.level) +
          ' first. ' +
          blocker.reason
        )
      }
      return 'Remove ' + label(d, data) + ' at level ' + String(blocker.level) + ' first. ' + blocker.reason
    }
  }
  function resetTree(treeId: number, selection?: TreeSelection) {
    if (!data) return 'Tree records are still loading.'
    const next = refundTree(build, treeId, data, selection)
    const reason = refundProblem(next)
    if (reason) return reason
    setBlocked(null)
    save(next)
  }
  const remove = (decision: Decision, target: HTMLElement) => {
    if (!data || !full) return
    const next = {
      ...build,
      levels: build.levels.map((l) =>
        l.decisions.includes(decision) ? { ...l, decisions: l.decisions.filter((d) => d !== decision) } : l
      )
    }
    const reason = decision.kind === 'rank' && refundProblem(next)
    if (reason) {
      setBlocked({ target, message: reason })
      return
    }
    setBlocked(null)
    save(next)
  }
  const updateBuild = (changes: Partial<Build>) => {
    save({ ...build, ...changes })
  }
  const race = data?.races.get(build.raceId ?? -1)
  const decisionsByGroup = Map.groupBy(
    level.decisions.map((decision, i) => ({ decision, i })),
    ({ decision }) =>
      decision.kind === 'rank' &&
      (data?.treeIndex.get(decision.tree)?.kind === 'epic-destiny' || decision.pool === 'Destiny Points')
        ? decisionGroupLabels.slotTree
        : decisionGroupLabels[decision.kind]
  )
  return (
    <CharacterIcons.Provider value={artwork}>
      <WorkspaceLayout
        tooltipClassName={styles.compactTooltip}
        tools={
          data && full && sheet
            ? [
                {
                  id: 'character-sheet',
                  label: 'Character Sheet',
                  icon: <IconShield size={20} />,
                  content: (
                    <Stack p='md' gap='md'>
                      <Badge>Level {sheet.level}</Badge>
                      {full.pending.some((v) => v.level <= index + 1) && (
                        <Alert color='yellow' title='Character sheet estimates'>
                          <Text size='xs'>
                            Some planned choices depend on unpublished game rules. This filter only changes the sheet
                            totals.
                          </Text>
                          <Button
                            size='compact-xs'
                            variant='subtle'
                            onClick={() => {
                              setVerifiedOnly((v) => !v)
                            }}
                          >
                            {verifiedOnly ? 'Include estimates' : 'Hide estimates'}
                          </Button>
                        </Alert>
                      )}
                      <SimpleGrid cols={3} spacing='xs'>
                        {abilities.map((a) => (
                          <div className={styles.score} key={a}>
                            <small>{a.slice(0, 3).toUpperCase()}</small>
                            <strong>{sheet.stats[a]}</strong>
                          </div>
                        ))}
                      </SimpleGrid>
                      <div className={styles.lines}>
                        {Object.entries({
                          'Base attack bonus': sheet.bab,
                          'Base Fortitude': sheet.baseSaves.fortitude,
                          'Base Reflex': sheet.baseSaves.reflex,
                          'Base Will': sheet.baseSaves.will,
                          'Fortitude save': sheet.saves.fortitude,
                          'Reflex save': sheet.saves.reflex,
                          'Will save': sheet.saves.will
                        }).map(([k, v]) => (
                          <div key={k}>
                            <span>{k}</span>
                            <b>{v}</b>
                          </div>
                        ))}
                      </div>
                      <Details s={sheet} data={data} add={add} />
                    </Stack>
                  )
                },
                {
                  id: 'decisions',
                  label: 'Level Decisions',
                  icon: <IconListCheck size={20} />,
                  content: (
                    <Stack p='md' gap='sm'>
                      <Text fw={650}>Decisions at level {index + 1}</Text>
                      {level.decisions.length === 0 && (
                        <Text size='sm' c='dimmed'>
                          No decisions at this level.
                        </Text>
                      )}
                      {Object.values(decisionGroupLabels).map((category) => {
                        const entries = decisionsByGroup.get(category)
                        if (!entries) return null
                        return (
                          <Paper key={category} component='section' aria-label={category} withBorder p='xs'>
                            <Stack gap='xs'>
                              <Text component='h3' size='xs' fw={700} c='dimmed'>
                                {category}
                              </Text>
                              {entries.map(({ decision, i }) => {
                                const name = label(decision, data)
                                return (
                                  <Group key={i} justify='space-between' wrap='nowrap'>
                                    <div>
                                      <Text size='sm'>{name}</Text>
                                      <Text size='xs' c='red'>
                                        {
                                          full.issues.find((issue) => issue.level === index + 1 && issue.index === i)
                                            ?.reason
                                        }
                                      </Text>
                                    </div>
                                    <ActionIcon
                                      variant='subtle'
                                      color='gray'
                                      aria-label={'Remove ' + name}
                                      onClick={(event) => {
                                        remove(decision, event.currentTarget)
                                      }}
                                    >
                                      <IconTrash size={16} />
                                    </ActionIcon>
                                  </Group>
                                )
                              })}
                            </Stack>
                          </Paper>
                        )
                      })}
                    </Stack>
                  )
                },
                {
                  id: 'build-settings',
                  label: 'Build Settings',
                  icon: <IconSettings size={20} />,
                  content: <BuildSettings build={build} data={data} update={updateBuild} />
                },
                {
                  id: 'account-bonuses',
                  label: 'Account Bonuses',
                  icon: <IconGift size={20} />,
                  content: <AccountBonuses build={build} update={updateBuild} />
                },
                {
                  id: 'tomes',
                  label: 'Tomes',
                  icon: <IconBooks size={20} />,
                  content: <Tomes build={build} data={data} update={updateBuild} />
                },
                {
                  id: 'past-lives',
                  label: 'Past Lives',
                  icon: <IconHistory size={20} />,
                  content: (
                    <PastLives
                      data={data}
                      saved={build.pastLives}
                      update={(pastLives) => {
                        updateBuild({ pastLives })
                      }}
                    />
                  )
                }
              ]
            : []
        }
      >
        <Container fluid py='sm'>
          {blocked && (
            <BuilderTooltip target={blocked.target} opened label={<span role='status'>{blocked.message}</span>} />
          )}
          <Stack gap='md'>
            <header className={styles.hero}>
              <Group gap='xs' wrap='nowrap' className={styles.identity}>
                <GameIcon id={race?.maleIconId ?? data?.classes.get(level.classId ?? -1)?.iconId} size={32} />
                <div>
                  <Title order={1}>Character Builder</Title>
                  <BuilderTooltip label={[build.name || 'My character', race?.name].filter(Boolean).join(' · ')}>
                    <Text size='sm' truncate>
                      {build.name || 'My character'}
                      {race ? ' · ' + race.name : ''}
                    </Text>
                  </BuilderTooltip>
                </div>
              </Group>
              <Group gap={5} wrap='nowrap' className={styles.headerActions}>
                <Button
                  variant='light'
                  onClick={() => {
                    setLibraryOpen(true)
                  }}
                >
                  <span className={styles.desktopLabel}>Saved characters</span>
                  <span className={styles.mobileLabel}>Saved</span>
                </Button>
                <BuilderTooltip label='Export character'>
                  <Button
                    variant='default'
                    aria-label='Export character'
                    onClick={() => {
                      downloadTextFile(JSON.stringify(build, null, 2), 'yourddo-character.json')
                    }}
                  >
                    <IconDownload size={16} />
                    <span className={styles.desktopLabel}>Export</span>
                  </Button>
                </BuilderTooltip>
                <FileButton
                  accept='.json,application/json'
                  onChange={(f) => {
                    void (async () => {
                      if (!f) return
                      try {
                        const b = parseBuild(await f.text())
                        create(b)
                        setSelected(1)
                      } catch {
                        setNotice('Invalid build file. Your current build was kept.')
                      }
                    })()
                  }}
                >
                  {(p) => (
                    <BuilderTooltip label='Import character'>
                      <Button {...p} variant='default' aria-label='Import character'>
                        <IconUpload size={16} />
                        <span className={styles.desktopLabel}>Import</span>
                      </Button>
                    </BuilderTooltip>
                  )}
                </FileButton>
                <BuilderTooltip label='Reset build'>
                  <Button
                    variant='default'
                    aria-label='Reset build'
                    onClick={() => {
                      setResetId(library.active)
                    }}
                  >
                    <IconRotateClockwise2 size={16} />
                    <span className={styles.desktopLabel}>Reset build</span>
                  </Button>
                </BuilderTooltip>
              </Group>
            </header>
            <Modal
              opened={resetId === library.active}
              onClose={() => {
                setResetId(null)
              }}
              title='Reset this build?'
              centered
              size='sm'
            >
              <Stack>
                <Text size='sm'>
                  Reset <strong>{build.name || 'Unnamed character'}</strong> to level 1? This clears creation settings,
                  tomes, account bonuses, and all choices across the 36-level plan. The saved character keeps its name.
                  This cannot be undone.
                </Text>
                <Group justify='flex-end'>
                  <Button
                    variant='default'
                    data-autofocus
                    onClick={() => {
                      setResetId(null)
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    color='red'
                    onClick={() => {
                      save({ ...newBuild(), name: build.name })
                      setSelected(1)
                      setTab('creation')
                      setGroup('race')
                      setVerifiedOnly(false)
                      setBlocked(null)
                      setResetId(null)
                    }}
                  >
                    Reset build
                  </Button>
                </Group>
              </Stack>
            </Modal>
            <Modal
              opened={libraryOpen}
              onClose={() => {
                setLibraryOpen(false)
              }}
              title='Saved characters'
              centered
            >
              <Stack>
                {library.characters.map((c) => (
                  <Button
                    key={c.id}
                    variant={c.id === library.active ? 'light' : 'default'}
                    justify='space-between'
                    rightSection={
                      <Badge size='xs'>
                        {c.build.levels.slice(0, 20).filter((l) => l.classId !== null).length}/20 heroic classes
                      </Badge>
                    }
                    onClick={() => {
                      open(c.id)
                      setSelected(1)
                      setGroup('race')
                      setTab('creation')
                      setLibraryOpen(false)
                    }}
                  >
                    {c.build.name || 'Unnamed character'}
                  </Button>
                ))}
                <Button
                  leftSection={<IconPlus size={15} />}
                  onClick={() => {
                    create(newBuild())
                    setSelected(1)
                    setGroup('race')
                    setTab('creation')
                    setLibraryOpen(false)
                  }}
                >
                  New character
                </Button>
              </Stack>
            </Modal>
            {notice && <Alert color='yellow'>{notice}</Alert>}
            {error && (
              <Alert color='red' title={error}>
                <Button
                  size='xs'
                  onClick={() => {
                    setError('')
                    retry((n) => n + 1)
                  }}
                >
                  Retry
                </Button>
              </Alert>
            )}
            {!data || !sheet || !full || !training ? (
              <Group role='status'>
                <Loader size='sm' />
                Loading character records…
              </Group>
            ) : (
              <>
                <Paper component='nav' aria-label='Level plan' withBorder p='xs' className={styles.levelPlan}>
                  {(
                    [
                      ['Heroic', 1, 20],
                      ['Epic', 21, 30],
                      ['Legendary', 31, 36]
                    ] as const
                  ).map(([era, start, end]) => (
                    <div className={styles.era} key={era}>
                      <strong>{era}</strong>
                      <div className={styles.levelNumbers}>
                        {build.levels.slice(start - 1, end).map((l, j) => {
                          const n = start + j,
                            cls = data.classes.get(l.classId ?? -1),
                            issue = full.issues.find((v) => v.level === n),
                            missing = full.incompleteLevels.get(n),
                            notes = [issue?.reason, ...(missing ?? [])].filter(Boolean).join(' · ')
                          return (
                            <BuilderTooltip
                              key={n}
                              label={['Level ' + String(n), cls?.name, notes].filter(Boolean).join(' · ')}
                            >
                              <button
                                type='button'
                                aria-label={'Level ' + String(n)}
                                aria-invalid={issue ? true : undefined}
                                aria-description={notes || undefined}
                                data-incomplete={!!missing || undefined}
                                aria-current={selected === n ? 'step' : undefined}
                                data-trained={!!cls || l.decisions.length > 0 || undefined}
                                onClick={() => {
                                  setSelected(n)
                                  const crossesTreeBoundary =
                                    n <= 20 !== heroic || n >= destinyUnlockLevel !== destiniesAvailable
                                  if (!treeTab || !crossesTreeBoundary) setTab('training')
                                }}
                              >
                                {n}
                              </button>
                            </BuilderTooltip>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </Paper>
                <Paper withBorder p={{ base: 'sm', sm: 'lg' }}>
                  <Stack>
                    <Group justify='space-between'>
                      <Title order={2} size='h3'>
                        Level {index + 1}
                      </Title>
                      <Group gap={4}>
                        <Text size='xs' c='dimmed' mr={4}>
                          {build.levels.slice(0, 20).filter((l) => l.classId !== null).length}/20 heroic classes
                          assigned
                        </Text>
                        <ActionIcon
                          aria-label='Previous level'
                          disabled={!index}
                          variant='default'
                          onClick={() => {
                            setSelected(index)
                          }}
                        >
                          <IconChevronLeft />
                        </ActionIcon>
                        <ActionIcon
                          aria-label='Next level'
                          disabled={index + 1 === build.levels.length}
                          variant='default'
                          onClick={() => {
                            setSelected(index + 2)
                          }}
                        >
                          <IconChevronRight />
                        </ActionIcon>
                      </Group>
                    </Group>
                    <Tabs value={tab} onChange={setTab} keepMounted={false}>
                      <Tabs.List className={styles.workspaceTabs}>
                        {(
                          [
                            ['creation', 'Creation', IconUser],
                            ['training', 'Training', IconBook2],
                            ...treeTabs
                          ] as const
                        ).map(([v, t, I]) => (
                          <Tabs.Tab value={v} key={v} leftSection={<I size={14} />}>
                            {t}
                          </Tabs.Tab>
                        ))}
                      </Tabs.List>
                      <Tabs.Panel pt='md' value='creation'>
                        <Creation
                          pointBuy={sheet.pointBuy}
                          train={() => {
                            setSelected(1)
                            setTab('training')
                          }}
                          b={build}
                          data={data}
                          update={updateBuild}
                        />
                      </Tabs.Panel>
                      <Tabs.Panel pt='md' value='training'>
                        <Training
                          key={String(index) + '-' + String(level.classId)}
                          data={data}
                          build={build}
                          s={training}
                          level={level}
                          fillClass={(id) => {
                            save({
                              ...build,
                              levels: build.levels.map((l, i) =>
                                i >= index && i < 20 && l.classId === null ? { ...l, classId: id } : l
                              )
                            })
                          }}
                          add={add}
                          patch={patch}
                        />
                      </Tabs.Panel>
                      {treeTabs.map(([value]) => (
                        <Tabs.Panel pt='md' value={value} key={value}>
                          <TreeWorkspace
                            build={build}
                            data={data}
                            s={training}
                            kind={kind}
                            setGroup={setGroup}
                            visible={visible}
                            treeOptions={treeOptions}
                            totalSpent={full?.spent}
                            update={(p) => {
                              save({ ...build, ...p })
                            }}
                            artStatus={artwork ? '' : artStatus}
                            add={add}
                            remove={remove}
                            resetTree={resetTree}
                          />
                        </Tabs.Panel>
                      ))}
                    </Tabs>
                  </Stack>
                </Paper>
                {tab !== 'creation' &&
                  (sheet.pointBuy.invalid.length > 0 ||
                    (sheet.pointBuy.remaining !== null && sheet.pointBuy.remaining < 0)) && (
                    <Alert color='red' title='Starting ability scores need attention'>
                      <Button
                        variant='subtle'
                        size='compact-xs'
                        onClick={() => {
                          setSelected(1)
                          setTab('creation')
                        }}
                      >
                        Review starting allocation
                      </Button>
                    </Alert>
                  )}
                {full.issues.length > 0 && (
                  <Paper withBorder p='md'>
                    <Title order={3} size='h5'>
                      Needs attention from level {full.issues[0].level}
                    </Title>
                    {full.issues.map((v, i) => (
                      <button
                        type='button'
                        className={styles.issue}
                        key={i}
                        onClick={() => {
                          setSelected(v.level)
                          setTab('training')
                        }}
                      >
                        <strong>Level {v.level}</strong>{' '}
                        {v.index >= 0 ? label(build.levels[v.level - 1].decisions[v.index], data) + ' · ' : ''}
                        {v.reason}
                      </button>
                    ))}
                  </Paper>
                )}
                {full.pending.length > 0 && (
                  <Paper withBorder p='md'>
                    <details>
                      <summary>Unverified rules ({full.pending.length})</summary>
                      {full.pending.map((v, i) => (
                        <button
                          key={i}
                          type='button'
                          className={styles.issue}
                          onClick={() => {
                            setSelected(v.level)
                            setTab('training')
                          }}
                        >
                          <strong>Level {v.level}</strong> · {v.reason}
                        </button>
                      ))}
                    </details>
                  </Paper>
                )}
              </>
            )}
          </Stack>
        </Container>
      </WorkspaceLayout>
    </CharacterIcons.Provider>
  )
}
