import { keyedEntries } from '../../shared/ui/keyedEntries'
import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  MultiSelect,
  Paper,
  Select,
  SimpleGrid,
  Switch,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { useEffect, useState } from 'react'
import type { Catalog, Named, Tree } from './catalog'
import { abilities, newBuild, type Build } from './model'
import { IconCompass, IconGitBranch, IconFlag, IconAdjustments } from '@tabler/icons-react'
import styles from './builder.module.css'
import { previewQuickStart, type EnhancementGoal } from './quickStartPlan'

const options = (values: Named[]) =>
  values.map((v) => ({ value: String(v.id), label: v.name })).sort((a, b) => a.label.localeCompare(b.label))

interface QuickStartProps {
  build: Build
  data: Catalog
  close: () => void
  create: (b: Build, enhancementLevel?: number) => void
}

export function QuickStart(props: Readonly<QuickStartProps>) {
  const [blank] = useState(newBuild)
  const [useCurrent, setUseCurrent] = useState(false)
  return (
    <QuickStartForm
      key={String(useCurrent)}
      {...props}
      build={useCurrent ? props.build : blank}
      useCurrent={useCurrent}
      toggleSource={() => {
        setUseCurrent(!useCurrent)
      }}
      currentName={props.build.name}
    />
  )
}

function DraftPreview({
  preview,
  data,
  priorities,
  increases,
  create,
  edit
}: Readonly<{
  preview: ReturnType<typeof previewQuickStart>
  data: Catalog
  priorities: string[]
  increases: string | null
  create: QuickStartProps['create']
  edit: () => void
}>) {
  return (
    <Stack>
      <Title order={3}>{preview.build.name}</Title>
      <Text size='sm'>
        {data.races.get(preview.build.raceId ?? -1)?.name} · {preview.build.alignment} · Through level{' '}
        {preview.sheet.level}
      </Text>
      <Paper withBorder p='md'>
        <Stack gap='xs'>
          <Text fw={650}>Starting abilities</Text>
          <Group gap='xs'>
            {preview.sheet.pointBuy.rows.map((r) => (
              <Badge variant='light' key={r.ability}>
                {r.ability.slice(0, 3)} {r.score}
              </Badge>
            ))}
          </Group>
          <Text size='sm'>{preview.sheet.pointBuy.remaining} starting points left to assign.</Text>
        </Stack>
      </Paper>
      <div>
        <Text fw={650}>Level-ups and skills</Text>
        <Text size='sm'>
          {increases
            ? String(preview.training.filter((l) => l.increases).length) + ' increases assigned to ' + increases + '. '
            : ''}
          {preview.training.reduce((n, l) => n + l.remaining, 0)} skill points left to assign across heroic levels.
        </Text>
        <details className={styles.quickPath}>
          <summary>
            <strong>Review training by level</strong>
          </summary>
          <div className={styles.quickTrainingRows}>
            {preview.training.map((l) => (
              <Text size='sm' key={l.level}>
                <strong>Level {l.level}</strong> ·{' '}
                {[
                  ...(l.performPoints ? [String(l.performPoints) + ' points in Perform (prerequisite)'] : []),
                  ...l.points.flatMap((p, i) =>
                    p ? [String(p) + ' points in ' + (data.skills.get(Number(priorities[i]))?.name ?? 'skill')] : []
                  ),
                  ...(l.increases && increases ? ['+1 ' + increases] : []),
                  ...(l.level <= 20 ? [String(l.remaining) + ' left'] : [])
                ].join(' · ')}
                {l.belowCap.length > 0 && ' · Below rank limit: ' + l.belowCap.join(', ')}
              </Text>
            ))}
          </div>
        </details>
      </div>
      {preview.feats.length > 0 && (
        <section className={styles.quickSection}>
          <Title order={3} size='h5'>
            Prerequisite feats
          </Title>
          <ul className={styles.quickPurchases}>
            {preview.feats.map((feat) => (
              <li key={[feat.level, feat.slot, feat.name].join('/')}>
                <strong>Level {feat.level}</strong> · {feat.name} · {feat.slot}
                {feat.provisional && ' (award count unconfirmed)'}
              </li>
            ))}
          </ul>
        </section>
      )}
      {preview.paths.length > 0 && (
        <section className={styles.quickSection}>
          <Group justify='space-between'>
            <Title order={3} size='h5'>
              Enhancement progression
            </Title>
            <Badge>{preview.sheet.pools['Ordinary AP']} AP left</Badge>
          </Group>
          {preview.paths.map(({ tree, goals: targets }) => (
            <Group key={tree.id} justify='space-between' wrap='nowrap'>
              <span className={styles.quickTreeLabel}>
                <strong>{tree.name}</strong>
                <span>{targets.map((g) => g.node.name).join(', ')}</span>
              </span>
              <Badge size='sm' variant='light'>
                {preview.sheet.spent.get(tree.id)} AP
              </Badge>
            </Group>
          ))}
          {preview.enhancementLevels.map(({ level, spent, purchases }, i) => (
            <details className={styles.quickPath} key={level} open={i === 0}>
              <summary>
                <strong>Level {level}</strong>
                <Badge size='sm' variant='light'>
                  {spent} AP
                </Badge>
              </summary>
              <ol className={styles.quickPurchases}>
                {keyedEntries(purchases).map(({ value: p, key }) => (
                  <li key={key}>
                    <strong>{p.name}</strong> · Rank {p.rank} · {p.cost} AP
                    <Text size='xs' c='dimmed'>
                      {p.tree} · {p.role}
                    </Text>
                  </li>
                ))}
              </ol>
            </details>
          ))}
        </section>
      )}
      <Text size='sm'>You can spend the remaining points and choose feats and spells in the builder.</Text>
      <Group justify='flex-end' gap='xs' className={styles.quickFooter}>
        <Button
          variant='default'
          onClick={() => {
            edit()
          }}
        >
          Edit priorities
        </Button>
        <Button
          onClick={() => {
            create(preview.build, preview.enhancementLevels[0]?.level)
          }}
        >
          Save as new character
        </Button>
      </Group>
    </Stack>
  )
}

const targetLevels = [20, 30, 36]

function QuickStartForm({
  build,
  data,
  close,
  create,
  useCurrent,
  toggleSource,
  currentName
}: QuickStartProps & {
  useCurrent: boolean
  toggleSource: () => void
  currentName: string
}) {
  const classes = [...data.classes.values()].filter((c) => c.kind === 'standard' || c.kind === 'archetype')
  const races = [...data.races.values()].filter((r) => !r.iconicClassId || r.id === build.raceId)
  const skills = [...data.skills.values()]
  const [classId, setClassId] = useState<number | null>(build.levels[0].classId)
  const [raceId, setRaceId] = useState<number | null>(build.raceId)
  const [primary, setPrimary] = useState<string | null>(null),
    [secondary, setSecondary] = useState<string | null>(null),
    [increases, setIncreases] = useState<string | null>(null)
  const [priorities, setPriorities] = useState<string[]>([])
  const [tierTree, setTierTree] = useState<string | null>(null)
  const [coreTree, setCoreTree] = useState<string | null>(null)
  const [through, setThrough] = useState(String(targetLevels.find((level) => level >= (build.plannedLevel ?? 20))))
  const [tiers, setTiers] = useState<string[]>([]),
    [core, setCore] = useState<string | null>(null)
  const [trees, setTrees] = useState<Tree[]>([]),
    [loading, setLoading] = useState(true)
  const [treeError, setTreeError] = useState(''),
    [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof previewQuickStart>>()
  useEffect(() => {
    let live = true
    const classIds = new Set([classId, ...build.levels.map((l) => l.classId)])
    const needed = [
      ...new Set(
        [...data.treeIndex.values()]
          .filter((t) => t.kind === 'class' && t.classIds?.some((id) => classIds.has(id)))
          .map((t) => t.id)
          .concat(build.levels.flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' ? [d.tree] : []))))
      )
    ]
    setLoading(true)
    setTreeError('')
    setTrees([])
    void Promise.all(needed.map(async (id) => data.trees.get(id) ?? data.loadTree(id)))
      .then((loaded) => {
        if (live) setTrees(loaded)
      })
      .catch(() => {
        if (live) setTreeError('Enhancement records could not be loaded.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [classId, build, data, retry])
  const goals: EnhancementGoal[] = trees
    .filter((t) => t.kind === 'class')
    .flatMap((tree) =>
      tree.nodes
        .filter((n) => n.tier === 5 || (n.tier === 0 && n.pointsSpentInTree === 40))
        .flatMap((node) => (node.ranks[0]?.choices ?? []).map((c) => ({ tree, node, choice: c.id })))
    )
  const goalKey = (g: EnhancementGoal) => [g.tree.id, g.node.location, g.choice].join('/')
  const selectedTiers = goals.filter((g) => tiers.includes(goalKey(g)))
  const treeOptions = (tier: boolean) =>
    options(trees.filter((t) => goals.some((g) => g.tree.id === t.id && (g.node.tier === 5) === tier)))
  const goalOptions = (isTier: boolean) =>
    goals
      .filter((g) => (g.node.tier === 5) === isTier && String(g.tree.id) === (isTier ? tierTree : coreTree))
      .map((g) => ({
        value: goalKey(g),
        disabled:
          isTier && selectedTiers.some((t) => t.tree.id !== g.tree.id || (t.node === g.node && t.choice !== g.choice)),
        label: g.node.ranks[0].choices.find((c) => c.id === g.choice)?.name ?? g.node.name
      }))
  const treePlaceholder = classId ? 'Choose a tree' : 'Choose a class first'
  const tierMissing = !!tierTree && !tiers.length
  const capstoneMissing = !!coreTree && !core
  const tierError = tierMissing ? 'Choose at least one ability, or clear the Tier 5 tree to skip it.' : undefined
  const capstoneError = capstoneMissing
    ? 'Choose a capstone ability, or clear the capstone tree to skip it.'
    : undefined
  const name = data.classes.get(classId ?? -1)?.name ?? 'Character'
  function review() {
    if (!classId || !raceId) return
    try {
      const result = previewQuickStart(
        build,
        { ...data, trees: new Map(trees.map((t) => [t.id, t])) },
        {
          classId,
          raceId,
          primary,
          secondary,
          increases,
          skills: priorities.map(Number),
          through: Number(through),
          goals: goals.filter((g) => [...tiers, core].includes(goalKey(g)))
        }
      )
      result.build.name = build.name === 'My character' ? name + ' draft' : build.name + ' (draft)'
      setPreview(result)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not prepare the draft.')
    }
  }
  return (
    <Modal
      opened
      onClose={close}
      classNames={{ header: styles.quickHeader, body: styles.quickBody }}
      title={
        <Group gap='sm'>
          <span className={styles.quickMark}>
            <IconCompass size={24} />
          </span>
          <Title order={2} size='h3'>
            {preview ? 'Review your draft' : 'Quick Start'}
          </Title>
        </Group>
      }
      size='xl'
      centered
    >
      {preview ? (
        <DraftPreview
          preview={preview}
          data={data}
          priorities={priorities}
          increases={increases}
          create={create}
          edit={() => {
            setPreview(undefined)
          }}
        />
      ) : (
        <Stack>
          <section className={styles.quickSection}>
            <Group justify='space-between' align='center'>
              <Title order={3} size='h5'>
                Character
              </Title>
              <Switch label={'Use current character · ' + currentName} checked={useCurrent} onChange={toggleSource} />
            </Group>
            <Text size='sm' c='dimmed'>
              Choose a race and a class to start your draft. You can leave training and enhancement choices open.
            </Text>
            <SimpleGrid cols={{ base: 1, xs: 2 }}>
              <Select
                label='Race'
                disabled={build.raceId !== null}
                placeholder='Choose a race'
                required
                value={raceId ? String(raceId) : null}
                data={options(races)}
                searchable
                allowDeselect={false}
                onChange={(v) => {
                  setRaceId(Number(v))
                }}
              />
              <Select
                label='Heroic class'
                placeholder='Choose a class'
                required
                value={classId ? String(classId) : null}
                data={options(classes)}
                searchable
                allowDeselect={false}
                onChange={(v) => {
                  setClassId(Number(v))
                  setTierTree(null)
                  setCoreTree(null)
                  setTiers([])
                  setCore(null)
                }}
              />
            </SimpleGrid>
          </section>
          <section className={styles.quickSection}>
            <Stack gap='sm'>
              <Title order={3} size='h5'>
                <IconAdjustments size={18} /> Training priorities
              </Title>
              <Text size='sm'>Starting points and enhancement choices favor your first ability, then your second.</Text>
              <SimpleGrid cols={{ base: 1, xs: 2 }}>
                <Select
                  label='First ability'
                  placeholder='Leave open'
                  clearable
                  data={[...abilities]}
                  value={primary}
                  onChange={(v) => {
                    if (v && v === secondary) setSecondary(primary)
                    setPrimary(v)
                  }}
                />
                <Select
                  label='Second ability'
                  placeholder='Leave open'
                  clearable
                  data={abilities.filter((a) => a !== primary)}
                  value={secondary}
                  onChange={setSecondary}
                />
                <Select
                  label='Ability to raise at level-up'
                  placeholder='Leave open'
                  clearable
                  data={[...abilities]}
                  value={increases}
                  onChange={setIncreases}
                />
                <Select
                  label='Plan through level'
                  data={targetLevels.map(String)}
                  value={through}
                  allowDeselect={false}
                  onChange={(v) => {
                    if (v) setThrough(v)
                  }}
                />
              </SimpleGrid>
            </Stack>
            <MultiSelect
              label='Skill priorities'
              placeholder='Choose skills in priority order'
              description='Pick skills in order. Each level fills the first skill to its rank limit before spending on the next.'
              searchable
              data={options(skills)}
              value={priorities}
              onChange={setPriorities}
            />
          </section>
          <section className={styles.quickSection}>
            <Title order={3} size='h5'>
              <IconGitBranch size={18} /> Enhancement goals
            </Title>
            <Text size='sm' c='dimmed'>
              Tier 5 abilities share one tree. Your capstone can come from a different tree.
            </Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <div className={styles.quickGoal}>
                <Select
                  label='Tier 5 tree'
                  placeholder={treePlaceholder}
                  disabled={!classId || loading}
                  searchable
                  clearable
                  data={treeOptions(true)}
                  value={tierTree}
                  onChange={(v) => {
                    setTierTree(v)
                    setTiers([])
                  }}
                  leftSection={<IconGitBranch size={16} />}
                />
                <MultiSelect
                  label='Tier 5 abilities'
                  disabled={!tierTree}
                  placeholder='Choose abilities'
                  error={tierError}
                  searchable
                  clearable
                  value={tiers}
                  onChange={setTiers}
                  data={goalOptions(true)}
                />
              </div>
              <div className={styles.quickGoal}>
                <Select
                  label='Capstone tree'
                  placeholder={treePlaceholder}
                  disabled={!classId || loading}
                  searchable
                  clearable
                  data={treeOptions(false)}
                  value={coreTree}
                  onChange={(v) => {
                    setCoreTree(v)
                    const choices = goals.filter((g) => String(g.tree.id) === v && g.node.tier === 0)
                    setCore(choices.length === 1 ? goalKey(choices[0]) : null)
                  }}
                  leftSection={<IconFlag size={16} />}
                />
                <Select
                  label='Capstone ability'
                  disabled={!coreTree}
                  placeholder='Choose the final core ability'
                  error={capstoneError}
                  searchable
                  clearable
                  value={core}
                  onChange={setCore}
                  data={goalOptions(false)}
                />
              </div>
            </SimpleGrid>
          </section>
          {treeError && (
            <Alert color='yellow'>
              {treeError}{' '}
              <Button
                size='compact-sm'
                onClick={() => {
                  setRetry(retry + 1)
                }}
              >
                Retry
              </Button>
            </Alert>
          )}
          {error && (
            <Alert color='orange' role='alert' title='Review these choices'>
              {error}
            </Alert>
          )}
          <Group justify='flex-end' gap='xs' className={styles.quickFooter}>
            <Button variant='default' onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={
                loading ||
                tierMissing ||
                capstoneMissing ||
                (!!treeError &&
                  (tiers.length > 0 ||
                    !!core ||
                    build.levels.some((l) => l.decisions.some((d) => d.kind === 'rank')))) ||
                !classId ||
                !raceId
              }
              onClick={review}
            >
              Preview draft
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  )
}
