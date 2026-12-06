import { PlannerNavigationGuard } from '../../shared/layout/PlannerEditActions'
import { keyedEntries } from '../../shared/ui/keyedEntries'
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
  IconSkull,
  IconShield,
  IconShare,
  IconSettings,
  IconTrash,
  IconUpload,
  IconUser
} from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import WorkspaceLayout from '../../shared/layout/WorkspaceLayout'
import { createCraftingCatalog } from '../../shared/layout/craftingSession'
import { downloadTextFile } from '../../shared/serialization/browser'
import { decisionLabel, loadCharacterCatalog, type Catalog } from './catalog'
import { BuilderTooltip } from './BuilderTooltip'
import { CharacterIcons, type CharacterArtwork } from './iconContext'
import { GameIcon } from './artwork'
import { AccountBonuses, BuildSettings, Tomes } from './BuildSetupTools'
import { PastLives } from './PastLives'
import { SharingTool } from './SharingTool'
import { ModifierPanel, FeaturePanels, SpellPanel } from './SheetPanels'
import { SheetDefenses } from './SheetDefenses'
import { QuickStart } from './QuickStart'
import { Creation } from './Creation'
import { Training } from './Training'
import { TreeWorkspace, type EnhancementGroup } from './TreeWorkspace'
import {
  abilities,
  lastPlannedLevel,
  newBuild,
  parseBuild,
  type Build,
  type TreeSelection,
  type Decision,
  type Level
} from './model'
import {
  calculate,
  skillScore,
  plannedDestinies,
  rankPurchase,
  refundTree,
  removalBlocker,
  treeProblem,
  type Sheet
} from './sheet'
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

function Details({ s, data, add }: Readonly<{ s: Sheet; data: Catalog; add: (d: Decision) => void }>) {
  return (
    <div className={styles.panelGrid}>
      <ModifierPanel sheet={s} skills={data.skills} />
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
          {[...data.skills.values()]
            .filter((skill) => s.skills.has(skill.id) || s.skillTomes.has(skill.id))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((skill) => {
              const { total } = skillScore(s, skill)
              return (
                <div key={skill.id}>
                  <Group justify='space-between'>
                    <Text size='sm'>{skill.name}</Text>
                    <Text size='sm'>
                      {total === null ? 'Requires training' : <>Total <strong>{total}</strong></>}
                    </Text>
                  </Group>
                  <Text size='xs' c='dimmed'>
                    {s.skills.get(skill.id) ?? 0} trained {s.skills.get(skill.id) === 1 ? 'rank' : 'ranks'}
                    {s.skillTomes.has(skill.id) ? ' · Tome +' + String(s.skillTomes.get(skill.id)) : ''}
                  </Text>
                </div>
              )
            })}
        </div>
      </Paper>
      <SpellPanel sheet={s} data={data} />
      <FeaturePanels sheet={s} add={add} />
    </div>
  )
}
function levelTreeTabs(
  requestedTab: string | null,
  group: EnhancementGroup,
  heroic: boolean,
  destiniesAvailable: boolean,
  hasReaper: boolean
) {
  const treeTabs = (
    [
      ['enhancements', 'Enhancements', IconGitBranch],
      ['destinies', 'Epic Destinies', IconStars],
      ['reaper', 'Reaper Enhancements', IconSkull]
    ] as const
  ).filter(([value]) => ({ enhancements: heroic, destinies: destiniesAvailable, reaper: hasReaper })[value])
  let tab = requestedTab
  if (requestedTab === 'enhancements' && !heroic) tab = 'destinies'
  if (requestedTab === 'destinies' && !destiniesAvailable) tab = 'enhancements'
  let kind: EnhancementGroup | 'epic-destiny' | 'reaper' = group
  if (tab === 'destinies') kind = 'epic-destiny'
  if (tab === 'reaper') kind = 'reaper'
  return { treeTabs, tab, kind }
}

export default function CharacterBuilderPage() {
  const load = useCatalog()
  const [artwork, setArtwork] = useState<CharacterArtwork>(),
    [artStatus, setArtStatus] = useState('')
  const [data, setData] = useState<Catalog>(),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  const {
    build,
    save,
    create,
    open,
    removeCharacter,
    library,
    unreadableCount,
    damagedRaw,
    recover,
    notice,
    setNotice,
    retrySave
  } = useBuildLibrary()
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
  const [quickStart, setQuickStart] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const deleting = library.characters.find((c) => c.id === deleteId)
  const [resetId, setResetId] = useState<number | null>(null)
  const [selected, setSelected] = useState(1),
    [requestedTab, setRequestedTab] = useState<string | null>('creation'),
    [group, setGroup] = useState<EnhancementGroup>('race')
  const [recovery, setRecovery] = useState<{ raw: string; build: Build } | null>(null)
  const [recoveryError, setRecoveryError] = useState('')
  async function confirmRecovery() {
    if (!recovery) return
    try {
      await recover(recovery.build, recovery.raw)
      setRecovery(null)
      setSelected(1)
    } catch (cause) {
      setRecoveryError(cause instanceof Error ? cause.message : 'Could not save the recovered library.')
    }
  }
  function importBuild(incoming: Build) {
    if (damagedRaw !== null) {
      setRecovery({ raw: damagedRaw, build: incoming })
      setRecoveryError('')
      return 'Review library recovery.'
    }
    create(incoming)
    setSelected(1)
    return 'Character imported.'
  }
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
  const { treeTabs, tab, kind } = levelTreeTabs(requestedTab, group, heroic, destiniesAvailable, !!data?.reaperRules)
  const treeTab = tab === 'enhancements' || tab === 'destinies' || tab === 'reaper'
  const training = useMemo(
    () => (data ? calculate(build, data, index + 1, false, tab === 'training') : null),
    [build, data, index, tab]
  )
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
    if (kind === 'reaper') return [...data.treeIndex.values()].filter((t) => t.kind === 'reaper')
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
  const sheetLevel = Math.max(1, lastPlannedLevel(build))
  const sheet = useMemo(() => (data ? calculate(build, data, sheetLevel, true) : null), [build, data, sheetLevel])
  const patch = (p: Partial<Level>, classTrees = build.classTrees, levelIndex = index) => {
    save({ ...build, classTrees, levels: build.levels.map((l, i) => (i === levelIndex ? { ...l, ...p } : l)) })
  }
  const add = (d: Decision) => {
    if (d.kind === 'rank' && (!training || !data || typeof rankPurchase(d, training, build, data) === 'string')) return
    const classTrees =
      d.kind === 'rank' && data?.treeIndex.get(d.tree)?.kind === 'class' ? training?.classTrees : build.classTrees
    const levelIndex = d.kind === 'toggle' ? sheetLevel - 1 : index
    patch({ decisions: [...build.levels[levelIndex].decisions, d] }, classTrees, levelIndex)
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
          (node?.name ?? 'the dependent enhancement') +
          ' rank ' +
          String(d.rank) +
          ' at level ' +
          String(blocker.level) +
          ' first. ' +
          blocker.reason
        )
      }
      return 'Remove ' + decisionLabel(d, data) + ' at level ' + String(blocker.level) + ' first. ' + blocker.reason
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
    ({ decision }) => {
      if (decision.kind === 'rank') {
        if (decision.pool === 'Reaper Points') return 'Reaper Enhancements'
        if (decision.pool === 'Destiny Points' || data?.treeIndex.get(decision.tree)?.kind === 'epic-destiny')
          return decisionGroupLabels.slotTree
      }
      return decisionGroupLabels[decision.kind]
    }
  )
  return (
    <CharacterIcons.Provider value={artwork}>
      <WorkspaceLayout
        toolPanelWidth='27.8rem'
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
                      <Text size='sm' fw={650}>
                        Build totals through level {sheet.level}
                      </Text>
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
                          'Class HP with Heroic Durability': sheet.classHP.subtotal,
                          'Offhand strike chance': String(sheet.combatChance.offhand) + '%',
                          'Strikethrough chance': String(sheet.combatChance.strikethrough) + '%',
                          'Base attack bonus': sheet.bab,
                          'Base Fortitude': sheet.baseSaves.fortitude,
                          'Base Reflex': sheet.baseSaves.reflex,
                          'Base Will': sheet.baseSaves.will
                        }).map(([k, v]) => (
                          <div key={k}>
                            <span>{k}</span>
                            <b>{v}</b>
                          </div>
                        ))}
                      </div>
                      <SheetDefenses build={build} sheet={sheet} data={data} update={updateBuild} />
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
                      {[...Object.values(decisionGroupLabels), 'Reaper Enhancements'].map((category) => {
                        const entries = decisionsByGroup.get(category)
                        if (!entries) return null
                        return (
                          <Paper key={category} component='section' aria-label={category} withBorder p='xs'>
                            <Stack gap='xs'>
                              <Text component='h3' size='xs' fw={700} c='dimmed'>
                                {category}
                              </Text>
                              {entries.map(({ decision, i }) => {
                                const name = decisionLabel(decision, data)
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
                },
                {
                  id: 'sharing',
                  label: 'Sharing',
                  icon: <IconShare size={20} />,
                  content: (
                    <SharingTool key={library.active} build={build} data={data} sheet={full} onImport={importBuild} />
                  )
                }
              ]
            : []
        }
      >
        <Container fluid py='sm'>
          {blocked && <BuilderTooltip target={blocked.target} opened label={<output>{blocked.message}</output>} />}
          <Stack gap='md'>
            <header className={styles.hero}>
              <Group gap='xs' wrap='nowrap' className={styles.identity}>
                <GameIcon id={race?.maleIconId ?? data?.classes.get(level.classId ?? -1)?.iconId} size={32} />
                <div>
                  <Group gap='xs'>
                    <Title order={1}>Character Builder</Title>
                    <Badge component='span' color='yellow.3' c='dark.9' variant='filled' title='Work in progress'>
                      Alpha
                    </Badge>
                  </Group>
                  <BuilderTooltip label={[build.name || 'My character', race?.name].filter(Boolean).join(' · ')}>
                    <Text size='sm' truncate>
                      {build.name || 'My character'}
                      {race ? ' · ' + race.name : ''}
                    </Text>
                  </BuilderTooltip>
                </div>
              </Group>
              <Group gap={5} wrap='nowrap' className={styles.headerActions}>
                {data && (
                  <Button
                    size='sm'
                    onClick={() => {
                      setQuickStart(true)
                    }}
                  >
                    Quick Start
                  </Button>
                )}
                <Button
                  variant='light'
                  onClick={() => {
                    setLibraryOpen(true)
                  }}
                >
                  <span className={styles.desktopLabel}>Saved characters</span>
                  <span className={styles.mobileLabel}>Saved</span>
                </Button>
                <BuilderTooltip label='Export character JSON'>
                  <Button
                    variant='default'
                    aria-label='Export character JSON'
                    onClick={() => {
                      downloadTextFile(JSON.stringify(build, null, 2), 'yourddo-character.json')
                    }}
                  >
                    <IconDownload size={16} />
                    <span className={styles.desktopLabel}>Export JSON</span>
                  </Button>
                </BuilderTooltip>
                <FileButton
                  accept='.json,application/json'
                  onChange={(f) => {
                    void (async () => {
                      if (!f) return
                      try {
                        const b = parseBuild(await f.text())
                        importBuild(b)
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
              opened={!!recovery}
              onClose={() => {
                setRecovery(null)
              }}
              title='Recover character library?'
              centered
              size='sm'
            >
              {recovery && (
                <Stack>
                  <Text size='sm'>
                    Replace the unreadable library with a new library containing{' '}
                    <strong>{recovery.build.name || 'Unnamed character'}</strong>? Download the damaged library if you
                    want to keep a copy.
                  </Text>
                  <Button
                    variant='light'
                    onClick={() => {
                      downloadTextFile(recovery.raw, 'yourddo-damaged-library.json')
                    }}
                  >
                    Download damaged library
                  </Button>
                  {recoveryError && <Alert color='red'>{recoveryError}</Alert>}
                  <Group justify='flex-end'>
                    <Button
                      variant='default'
                      data-autofocus
                      onClick={() => {
                        setRecovery(null)
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      color='red'
                      onClick={() => {
                        void confirmRecovery()
                      }}
                    >
                      Replace library
                    </Button>
                  </Group>
                </Stack>
              )}
            </Modal>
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
                      setRequestedTab('creation')
                      setGroup('race')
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
                setDeleteId(null)
                setLibraryOpen(false)
              }}
              title={deleting ? 'Delete saved character?' : 'Saved characters'}
              centered
            >
              {deleting ? (
                <Stack>
                  <Text size='sm'>
                    Permanently delete <strong>{deleting.build.name || 'Unnamed character'}</strong> from this browser?
                  </Text>
                  <Group justify='flex-end'>
                    <Button
                      variant='default'
                      data-autofocus
                      onClick={() => {
                        setDeleteId(null)
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      color='red'
                      onClick={() => {
                        removeCharacter(deleting.id)
                        if (deleting.id === library.active) {
                          setSelected(1)
                          setRequestedTab('creation')
                          setGroup('race')
                          setBlocked(null)
                        }
                        setDeleteId(null)
                      }}
                    >
                      Delete character
                    </Button>
                  </Group>
                </Stack>
              ) : (
                <Stack>
                  {library.characters.map((c) => (
                    <Group key={c.id} gap='xs' wrap='nowrap'>
                      <Button
                        flex={1}
                        miw={0}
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
                          setRequestedTab('creation')
                          setLibraryOpen(false)
                        }}
                      >
                        {c.build.name || 'Unnamed character'}
                      </Button>
                      <ActionIcon
                        color='red'
                        variant='subtle'
                        size='lg'
                        aria-label={'Delete ' + (c.build.name || 'Unnamed character')}
                        title='Delete saved character'
                        onClick={() => {
                          setDeleteId(c.id)
                        }}
                      >
                        <IconTrash size={17} />
                      </ActionIcon>
                    </Group>
                  ))}
                  <Button
                    variant='default'
                    onClick={() => {
                      create({ ...build, name: build.name + ' (copy)' })
                      setLibraryOpen(false)
                    }}
                  >
                    Duplicate current character
                  </Button>
                  <Button
                    leftSection={<IconPlus size={15} />}
                    onClick={() => {
                      create(newBuild())
                      setSelected(1)
                      setGroup('race')
                      setRequestedTab('creation')
                      setLibraryOpen(false)
                    }}
                  >
                    New character
                  </Button>
                </Stack>
              )}
            </Modal>
            {quickStart && data && (
              <QuickStart
                data={data}
                build={build}
                close={() => {
                  setQuickStart(false)
                }}
                create={(draft, enhancementLevel) => {
                  create(draft)
                  setQuickStart(false)
                  setSelected(enhancementLevel ?? 1)
                  setRequestedTab(enhancementLevel ? 'enhancements' : 'creation')
                  setGroup('class')
                }}
              />
            )}
            {unreadableCount > 0 && (
              <Alert color='yellow' title='Saved character recovery'>
                {unreadableCount === 1
                  ? 'One saved character could'
                  : String(unreadableCount) + ' saved characters could'}{' '}
                not be opened. The original data is still in this browser.
              </Alert>
            )}
            {retrySave && <PlannerNavigationGuard />}
            {(notice || retrySave) && (
              <Alert color='yellow'>
                {notice}
                {damagedRaw !== null && (
                  <Button
                    size='compact-sm'
                    variant='light'
                    ml='xs'
                    onClick={() => {
                      downloadTextFile(damagedRaw, 'yourddo-damaged-library.json')
                    }}
                  >
                    Download damaged library
                  </Button>
                )}
                {retrySave && (
                  <Button size='compact-sm' variant='light' ml='xs' onClick={retrySave}>
                    Retry save
                  </Button>
                )}
              </Alert>
            )}
            {error && (
              <Alert color='red' title={error}>
                <Button
                  size='xs'
                  onClick={() => {
                    setError('')
                    setAttempt((n) => n + 1)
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
                                aria-label={['Level ' + String(n), notes].filter(Boolean).join(' · ')}
                                data-invalid={!!issue || undefined}
                                data-incomplete={!!missing || undefined}
                                aria-current={selected === n ? 'step' : undefined}
                                data-trained={!!cls || l.decisions.length > 0 || undefined}
                                onClick={() => {
                                  setSelected(n)
                                  const crossesTreeBoundary =
                                    n <= 20 !== heroic || n >= destinyUnlockLevel !== destiniesAvailable
                                  if (tab !== 'reaper' && (!treeTab || !crossesTreeBoundary))
                                    setRequestedTab('training')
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
                    <Tabs value={tab} onChange={setRequestedTab} keepMounted={false}>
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
                            setRequestedTab('training')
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
                            plan={full}
                            kind={kind}
                            setGroup={setGroup}
                            visible={visible}
                            treeOptions={treeOptions}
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
                          setRequestedTab('creation')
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
                    {keyedEntries(full.issues).map(({ value: v, key }) => (
                      <button
                        type='button'
                        className={styles.issue}
                        key={key}
                        onClick={() => {
                          setSelected(v.level)
                          setRequestedTab('training')
                        }}
                      >
                        <strong>Level {v.level}</strong>{' '}
                        {v.index >= 0 ? decisionLabel(build.levels[v.level - 1].decisions[v.index], data) + ' · ' : ''}
                        {v.reason}
                      </button>
                    ))}
                  </Paper>
                )}
                {full.pending.length > 0 && (
                  <Paper withBorder p='md'>
                    <details>
                      <summary>Unverified rules ({full.pending.length})</summary>
                      {keyedEntries(full.pending).map(({ value: v, key }) => (
                        <button
                          key={key}
                          type='button'
                          className={styles.issue}
                          onClick={() => {
                            setSelected(v.level)
                            setRequestedTab('training')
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
