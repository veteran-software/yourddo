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
  Title,
  Tooltip
} from '@mantine/core'
import {
  IconBook2,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconGitBranch,
  IconPlus,
  IconRotateClockwise2,
  IconStars,
  IconShield,
  IconTrash,
  IconUpload,
  IconUser
} from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import { createCraftingCatalog } from '../../shared/layout/craftingSession'
import { downloadTextFile } from '../../shared/serialization/browser'
import { loadCharacterCatalog, resolveCasting, type Catalog } from './catalog'
import { CharacterIcons } from './iconContext'
import { GameIcon } from './artwork'
import { Creation } from './Creation'
import { Training } from './Training'
import { recommendDestinies } from './destinyRecommendations'
import { TreeWorkspace, type EnhancementGroup } from './TreeWorkspace'
import { abilities, newBuild, parseBuild, type Decision, type Level } from './model'
import { calculate, plannedDestinies, rankPurchase, removalBlocker, treeProblem, type Sheet } from './sheet'
import styles from './builder.module.css'

import { useBuildLibrary } from './library'
const useCatalog = createCraftingCatalog(loadCharacterCatalog)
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
      return (data.spells.get(d.spellId)?.name ?? String(d.spellId)) + ' · casting ' + String(d.castingId)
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
          {!s.learned.length && !s.granted.size && (
            <Text size='sm' c='dimmed'>
              No spells at this level.
            </Text>
          )}
          {s.learned.map((v) => {
            const spell = resolveCasting(data, v)
            return (
              <Text size='sm' key={String(v.classId) + '-' + String(v.castingId)}>
                <GameIcon id={spell?.iconId} size={18} /> Learned · {data.classes.get(v.classId)?.name} · {spell?.name}{' '}
                · casting {v.castingId}
                {v.option
                  ? ' · ' +
                    (data.spells.get(spell?.castingChoices?.find((c) => c.castingId === v.option)?.spellId ?? -1)
                      ?.name ?? String(v.option))
                  : ''}
              </Text>
            )
          })}
          {[...s.granted].map(([castingId, spellId]) => (
            <Text size='sm' key={castingId}>
              <GameIcon id={data.spells.get(spellId)?.iconId} size={18} /> Granted ·{' '}
              {data.spells.get(spellId)?.name ?? spellId} · casting {castingId}
            </Text>
          ))}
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
              Total skill points, some class and racial feat award counts, ordinary AP awards and spell learning without
              a known-spell table are unpublished. Projected choices are labeled. Equipment and armor penalties are
              outside these purchased ranks.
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
  const [artwork, setArtwork] = useState<Map<number, string>>(),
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
    [tab, setTab] = useState<string | null>('creation'),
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
  const training = useMemo(
    () => (data ? calculate(build, data, index + 1, false, tab === 'training') : null),
    [build, data, index, tab]
  )
  const treeTab = tab === 'enhancements' || tab === 'destinies'
  const kind = tab === 'destinies' ? 'epic-destiny' : group
  const full = useMemo(() => (data ? calculate(build, data) : null), [data, build])
  const destinyRoster = useMemo(
    () =>
      kind === 'epic-destiny' && data ? [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny') : [],
    [kind, data]
  )
  const recommendations = useMemo(() => {
    if (!data || !full || !destinyRoster.length) return []
    const trees = destinyRoster.flatMap((entry) => {
      const tree = data.trees.get(entry.id)
      return tree ? [tree] : []
    })
    return trees.length === destinyRoster.length ? recommendDestinies(build, full, data, trees) : null
  }, [data, full, destinyRoster, build])
  const visible = useMemo(() => {
    if (!treeTab || !data || !training || !full) return []
    if (kind === 'epic-destiny') {
      const selectedIds = plannedDestinies(build, data, full.slotted)
      return destinyRoster.filter((t) => selectedIds.includes(t.id))
    }
    const raceId = data.classes.get(build.iconicId ?? -1)?.raceId ?? build.raceId ?? undefined
    return [...data.treeIndex.values()].filter((t) => {
      if (t.kind !== kind) return false
      return !treeProblem(data.trees.get(t.id) ?? t, training, build, raceId, data)
    })
  }, [treeTab, data, training, full, build, kind, destinyRoster])
  const needed = useMemo(
    () => [
      ...new Set([
        ...visible.map((t) => t.id),
        ...build.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : [])))
      ])
    ],
    [visible, build.levels]
  )
  useEffect(() => {
    if (!data) return
    const required = needed.filter((id) => data.treeIndex.has(id) && !data.trees.has(id))
    const missing = required.length ? required : destinyRoster.filter((t) => !data.trees.has(t.id)).map((t) => t.id)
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
  }, [needed, destinyRoster, data, attempt])
  const sheet = useMemo(
    () => (data && verifiedOnly ? calculate(build, data, index + 1, true) : training),
    [build, data, index, verifiedOnly, training]
  )
  const patch = (p: Partial<Level>) => {
    save({ ...build, levels: build.levels.map((l, i) => (i === index ? { ...l, ...p } : l)) })
  }
  const add = (d: Decision) => {
    if (d.kind === 'rank' && (!training || !data || typeof rankPurchase(d, training, build, data) === 'string')) return
    patch({ decisions: [...level.decisions, d] })
  }
  const remove = (decision: Decision, target: HTMLElement) => {
    if (!data || !full) return
    const next = {
      ...build,
      levels: build.levels.map((l) =>
        l.decisions.includes(decision) ? { ...l, decisions: l.decisions.filter((d) => d !== decision) } : l
      )
    }
    if (decision.kind === 'rank') {
      if (needed.some((id) => data.treeIndex.has(id) && !data.trees.has(id))) {
        setBlocked({ target, message: 'The planner needs the saved tree records to check dependent ranks.' })
        return
      }
      const blocker = removalBlocker(next, build, full, data)
      if (blocker) {
        setBlocked({
          target,
          message:
            'Remove ' +
            label(blocker.decision, data) +
            ' at level ' +
            String(blocker.level) +
            ' first. ' +
            blocker.reason +
            '.'
        })
        return
      }
    }
    setBlocked(null)
    save(next)
  }
  const race = data?.races.get(build.raceId ?? -1)
  return (
    <CharacterIcons.Provider value={artwork}>
      <Container fluid py='sm'>
        {blocked && (
          <Tooltip
            target={blocked.target}
            opened
            multiline
            withArrow
            w={280}
            label={<span role='status'>{blocked.message}</span>}
          />
        )}
        <Stack gap='md'>
          <header className={styles.hero}>
            <Group gap='xs' wrap='nowrap' className={styles.identity}>
              <GameIcon id={race?.maleIconId ?? data?.classes.get(level.classId ?? -1)?.iconId} size={32} />
              <div>
                <Title order={1}>Character Builder</Title>
                <Text size='sm' truncate title={[build.name, race?.name].filter(Boolean).join(' · ')}>
                  {build.name || 'My character'}
                  {race ? ' · ' + race.name : ''}
                </Text>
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
              <Button
                variant='default'
                aria-label='Export character'
                title='Export character'
                onClick={() => {
                  downloadTextFile(JSON.stringify(build, null, 2), 'yourddo-character.json')
                }}
              >
                <IconDownload size={16} />
                <span className={styles.desktopLabel}>Export</span>
              </Button>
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
                  <Button {...p} variant='default' aria-label='Import character' title='Import character'>
                    <IconUpload size={16} />
                    <span className={styles.desktopLabel}>Import</span>
                  </Button>
                )}
              </FileButton>
              <Button
                variant='default'
                aria-label='Reset build'
                title='Reset build'
                onClick={() => {
                  setResetId(library.active)
                }}
              >
                <IconRotateClockwise2 size={16} />
                <span className={styles.desktopLabel}>Reset build</span>
              </Button>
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
                          cls = data.classes.get(l.classId ?? -1)
                        return (
                          <button
                            key={n}
                            type='button'
                            aria-label={'Level ' + String(n)}
                            aria-current={selected === n ? 'step' : undefined}
                            data-trained={!!cls || l.decisions.length > 0 || undefined}
                            title={'Level ' + String(n) + (cls ? ' · ' + cls.name : '')}
                            onClick={() => {
                              setSelected(n)
                              setTab('training')
                            }}
                          >
                            {n}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </Paper>
              <div className={styles.layout} data-tree-workspace={treeTab || undefined}>
                <Paper withBorder p={{ base: 'sm', sm: 'lg' }} className={styles.editor}>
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
                            ['enhancements', 'Enhancements', IconGitBranch],
                            ['destinies', 'Epic Destinies', IconStars],
                            ['sheet', 'Sheet', IconShield]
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
                          update={(p) => {
                            save({ ...build, ...p })
                          }}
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
                      {['enhancements', 'destinies'].map((value) => (
                        <Tabs.Panel pt='md' value={value} key={value}>
                          <TreeWorkspace
                            build={build}
                            data={data}
                            s={training}
                            kind={kind}
                            setGroup={setGroup}
                            visible={visible}
                            recommendations={recommendations}
                            update={(p) => {
                              save({ ...build, ...p })
                            }}
                            artStatus={artwork ? '' : artStatus}
                            add={add}
                            remove={remove}
                          />
                        </Tabs.Panel>
                      ))}
                      <Tabs.Panel pt='md' value='sheet'>
                        <Details s={sheet} data={data} add={add} />
                      </Tabs.Panel>
                    </Tabs>
                    {level.decisions.length > 0 && (
                      <>
                        <Title order={3} size='h5'>
                          Decisions at level {index + 1}
                        </Title>
                        {level.decisions.map((d, i) => (
                          <Group key={i} justify='space-between' wrap='nowrap'>
                            <div>
                              <Text size='sm'>{label(d, data)}</Text>
                              <Text size='xs' c='red'>
                                {sheet.issues.find((v) => v.level === index + 1 && v.index === i)?.reason}
                              </Text>
                            </div>
                            <ActionIcon
                              variant='subtle'
                              color='gray'
                              aria-label={'Remove ' + label(d, data)}
                              onClick={(event) => {
                                remove(d, event.currentTarget)
                              }}
                            >
                              <IconTrash size={16} />
                            </ActionIcon>
                          </Group>
                        ))}
                      </>
                    )}
                  </Stack>
                </Paper>
                <aside className={styles.sheet}>
                  <Paper withBorder p='md'>
                    <Stack gap='md'>
                      <Group justify='space-between'>
                        <Title order={2} size='h4'>
                          Character sheet
                        </Title>
                        <Badge>Level {index + 1}</Badge>
                      </Group>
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
                      {full.pending.some((v) => v.level <= index + 1) && (
                        <Alert color='yellow' title={verifiedOnly ? 'Verified choices only' : 'Projected sheet'}>
                          <Text size='xs'>Some planned choices depend on unpublished award rules.</Text>
                          <Button
                            size='compact-xs'
                            variant='subtle'
                            onClick={() => {
                              setVerifiedOnly((v) => !v)
                            }}
                          >
                            {verifiedOnly ? 'Include provisional choices' : 'Show verified choices only'}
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
                          'Fortitude save': sheet.saves.fortitude,
                          'Reflex save': sheet.saves.reflex,
                          'Will save': sheet.saves.will,
                          ...sheet.pools,
                          'Ordinary AP': sheet.ordinarySpent,
                          'Fate Points': sheet.fate,
                          'Permanent Destiny Points': sheet.permanent
                        }).map(([k, v]) => (
                          <div key={k}>
                            <span>{k === 'Ordinary AP' ? 'Ordinary AP planned' : k}</span>
                            <b>{v}</b>
                          </div>
                        ))}
                      </div>
                      {index >= 19 && (
                        <Text size='xs'>
                          Fate bonuses · +{sheet.fate * data.destinyRules.maxHitPointsPerFatePoint} HP · +
                          {sheet.fate * data.destinyRules.maxSpellPointsPerFatePoint} SP.{' '}
                          {data.destinyRules.epicStrikesShareCooldown ? 'Epic Strikes share a cooldown.' : ''}
                        </Text>
                      )}
                    </Stack>
                  </Paper>
                  {full.issues.length > 0 && (
                    <Paper withBorder p='md'>
                      <Title order={3} size='h5'>
                        Needs attention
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
                        <summary>Unverified awards ({full.pending.length})</summary>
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
                </aside>
              </div>
            </>
          )}
        </Stack>
      </Container>
    </CharacterIcons.Provider>
  )
}
