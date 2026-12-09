import {
  Alert,
  Button,
  Center,
  CloseButton,
  Group,
  List,
  Loader,
  Modal,
  Progress,
  Stack,
  Tabs,
  Text,
  TextInput
} from '@mantine/core'
import { IconListCheck, IconRoute } from '@tabler/icons-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import TrackerLayout from '../../shared/layout/TrackerLayout.tsx'
import { createBackup, downloadBackup, parseBackup } from './backup.ts'
import SagaList from './components/SagaList.tsx'
import SagaSessionPlanner from './components/SagaSessionPlanner.tsx'
import { InvalidSagaTrackerDataError, loadSagaTrackerData } from './data.ts'
import {
  categorizeSagas,
  getSagaCompletionState,
  groupQuestsBySaga,
  isSearchActive,
  questCompletionTime,
  resetProgress,
  sagaMatchesSearch,
  startNewRun,
  toggleQuest,
  toggleSagaQuests,
  toggleTurnedIn
} from './logic.ts'
import type {
  SagaCategory,
  SagaStatusMap,
  SagaTrackerData,
  SagaTrackerProgress,
  TimestampMap
} from './sagaTracker.types.ts'
import { loadProgress, readActiveTab, saveProgress, writeActiveTab } from './storage.ts'

type InitializationState =
  | { status: 'loading' }
  | { status: 'error'; cause: unknown }
  | { status: 'ready'; data: SagaTrackerData; storageAvailable: boolean }

interface Feedback {
  color: 'green' | 'red' | 'yellow'
  message: string
}

const SagaTrackerPage = () => {
  const [initialization, setInitialization] = useState<InitializationState>({ status: 'loading' })
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [sagaStatus, setSagaStatus] = useState<SagaStatusMap>({})
  const [questDoneAt, setQuestDoneAt] = useState<TimestampMap>({})
  const [turnedInAt, setTurnedInAt] = useState<TimestampMap>({})
  const [view, setView] = useState<'progress' | 'session'>('progress')
  const [activeTab, setActiveTab] = useState<SagaCategory>(readActiveTab)
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedSagaIds, setExpandedSagaIds] = useState<Set<string>>(() => new Set())
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [resetOpened, setResetOpened] = useState(false)
  const [storageWarning, setStorageWarning] = useState(false)
  const lastSaved = useRef<SagaTrackerProgress>(undefined)
  const writes = useRef(Promise.resolve())
  const replaceProgress = useRef(false)
  const importRequest = useRef(0)
  const importInputRef = useRef<HTMLInputElement>(null)

  const data = initialization.status === 'ready' ? initialization.data : null
  const questsBySaga = useMemo(() => (data ? groupQuestsBySaga(data.sagas, data.quests) : {}), [data])
  const categorizedSagas = useMemo(() => (data ? categorizeSagas(data.sagas) : null), [data])
  const effectiveSagaStatus = useMemo(() => {
    if (!data) return sagaStatus
    return Object.fromEntries(
      data.sagas.map(({ id }) => {
        const quests = questsBySaga[id] ?? []
        const completed =
          quests.length > 0
            ? getSagaCompletionState(id, quests, questDoneAt, turnedInAt) === 'complete'
            : (sagaStatus[id]?.completed ?? false)
        return [id, { ...sagaStatus[id], completed, turnedIn: sagaStatus[id]?.turnedIn ?? false }]
      })
    )
  }, [data, questDoneAt, questsBySaga, sagaStatus, turnedInAt])
  const progress = useMemo<SagaTrackerProgress>(
    () => ({ sagaStatus: effectiveSagaStatus, questDoneAt, turnedInAt }),
    [effectiveSagaStatus, questDoneAt, turnedInAt]
  )
  const completedCount = Object.values(effectiveSagaStatus).filter((status) => status?.completed).length

  useEffect(() => {
    let active = true
    loadSagaTrackerData()
      .then(async (loadedData) => {
        const loadedProgress = await loadProgress(loadedData.sagas, loadedData.quests)
        if (!active) return
        lastSaved.current = loadedProgress.progress
        setSagaStatus(loadedProgress.progress.sagaStatus)
        setQuestDoneAt(loadedProgress.progress.questDoneAt)
        setTurnedInAt(loadedProgress.progress.turnedInAt)
        setStorageWarning(!loadedProgress.storageAvailable)
        setInitialization({ status: 'ready', data: loadedData, storageAvailable: loadedProgress.storageAvailable })
      })
      .catch((cause: unknown) => {
        if (active) setInitialization({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [loadAttempt])

  useLayoutEffect(() => {
    if (!data) return
    let active = true
    const replace = replaceProgress.current
    replaceProgress.current = false
    writes.current = writes.current
      .then(async () => {
        const before = lastSaved.current
        const conflicts = new Map<string, number | undefined>()
        const runConflicts = new Map<string, { status: SagaStatusMap[string]; cutoff?: number }>()
        const saved = await saveProgress(
          data.sagas,
          progress,
          undefined,
          before && !replace
            ? {
                before, quests: data.quests,
                onQuestConflict: (id, stored) => conflicts.set(id, stored),
                onRunConflict: (id, status, cutoff) => runConflicts.set(id, { status, cutoff })
              }
            : undefined
        )
        if (active) setStorageWarning(!saved)
        if (!saved) return
        let persisted = progress.questDoneAt
        for (const [id, stored] of conflicts) {
          persisted = toggleQuest(persisted, id, stored !== undefined, stored ?? 0)
          setQuestDoneAt((current) =>
            current[id] === progress.questDoneAt[id]
              ? toggleQuest(current, id, stored !== undefined, stored ?? 0)
              : current
          )
        }
        for (const [id, { status, cutoff }] of runConflicts) {
          if (!active) continue
          setSagaStatus((current) => ({ ...current, [id]: status }))
          setTurnedInAt((current) => toggleQuest(current, id, cutoff !== undefined, cutoff ?? 0))
        }
        if (runConflicts.size)
          setFeedback({ color: 'yellow', message: 'The saga run changed in another tab. The newer run was kept.' })
        else if (conflicts.size)
          setFeedback({ color: 'yellow', message: 'Quest progress changed in another tab. The newer edit was kept.' })
        lastSaved.current = conflicts.size ? { ...progress, questDoneAt: persisted } : progress
      })
      .catch(() => {
        if (active) setStorageWarning(true)
      })
    return () => {
      active = false
    }
  }, [data, progress])

  const retry = () => {
    setFeedback(null)
    setInitialization({ status: 'loading' })
    setLoadAttempt((attempt) => attempt + 1)
  }

  const changeTab = (value: string | null) => {
    const category = value === 'epic' || value === 'legendary' ? value : 'heroic'
    setActiveTab(category)
    writeActiveTab(category)
  }

  const setQuestCompletion = (id: string, completedAt: number | undefined, expected?: number) => {
    setQuestDoneAt((current) => {
      if (expected !== undefined && current[id] !== expected) return current
      return toggleQuest(current, id, completedAt !== undefined, completedAt ?? 0)
    })
  }

  const runCutoff = (sagaId: string) => Math.max(
    Date.now(), turnedInAt[sagaId] ?? 0, ...(questsBySaga[sagaId] ?? []).map((quest) => questDoneAt[quest.id] ?? 0)
  )

  const toggleExpanded = (sagaId: string) => {
    setExpandedSagaIds((previous) => {
      const next = new Set(previous)
      if (next.has(sagaId)) next.delete(sagaId)
      else next.add(sagaId)
      return next
    })
  }

  const handleImport = async (file: File | undefined) => {
    if (!file || !data) return
    const request = ++importRequest.current
    try {
      const text = await file.text()
      if (request !== importRequest.current) return
      const parsed = JSON.parse(text) as unknown
      const { progress: imported, matched, total } = parseBackup(parsed, data.sagas, data.quests)
      replaceProgress.current = true
      setSagaStatus(imported.sagaStatus)
      setQuestDoneAt(imported.questDoneAt)
      setTurnedInAt(imported.turnedInAt)
      setFeedback({
        color: matched === total ? 'green' : 'yellow',
        message: `Saga Tracker backup imported. ${String(matched)} of ${String(total)} records matched.`
      })
    } catch (cause) {
      if (request !== importRequest.current) return
      setFeedback({
        color: 'red',
        message: cause instanceof Error ? cause.message : 'The selected backup could not be imported.'
      })
    } finally {
      if (request === importRequest.current && importInputRef.current) importInputRef.current.value = ''
    }
  }

  async function exportProgress() {
    if (!data) return

    try {
      await writes.current
      let snapshot = progress
      if (lastSaved.current === progress) {
        const latest = await loadProgress(data.sagas, data.quests, undefined, false)
        if (latest.storageAvailable) snapshot = latest.progress
      }
      downloadBackup(createBackup(data.sagas, snapshot))
      setFeedback({ color: 'green', message: 'Saga Tracker backup exported successfully.' })
    } catch {
      setFeedback({ color: 'red', message: 'The Saga Tracker backup could not be exported.' })
    }
  }
  const actions = data && (
    <>
      <Button
        variant='default'
        onClick={() => {
          void exportProgress()
        }}
      >
        Export
      </Button>
      <Button
        variant='default'
        onClick={() => {
          importInputRef.current?.click()
        }}
      >
        Import
      </Button>
      <input
        ref={importInputRef}
        type='file'
        accept='application/json,.json'
        aria-label='Import Saga Tracker backup'
        style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}
        onChange={(event) => {
          void handleImport(event.currentTarget.files?.[0])
        }}
      />
      <Button
        color='red'
        variant='light'
        onClick={() => {
          setResetOpened(true)
        }}
        disabled={data.sagas.length === 0}
      >
        Reset Progress
      </Button>
    </>
  )

  const controls =
    data && view === 'progress' ? (
      <TextInput
        label='Search sagas and quests'
        placeholder='Enter at least 3 characters'
        value={searchQuery}
        onChange={(event) => {
          setSearchQuery(event.currentTarget.value)
        }}
        rightSection={
          searchQuery.length > 0 && (
            <CloseButton
              aria-label='Clear search'
              onClick={() => {
                setSearchQuery('')
              }}
              size='sm'
            />
          )
        }
      />
    ) : undefined

  let content
  if (initialization.status === 'loading') {
    content = (
      <Center mih={240} role='status' aria-live='polite'>
        <Stack gap='xs' align='center'>
          <Loader size='sm' />
          <Text c='dimmed'>Loading Saga Tracker…</Text>
        </Stack>
      </Center>
    )
  } else if (initialization.status === 'error') {
    const invalid = initialization.cause instanceof InvalidSagaTrackerDataError
    content = (
      <Alert color='red' title={invalid ? 'Published Saga Tracker data is invalid' : 'Saga Tracker is unavailable'}>
        <Stack gap='sm' align='flex-start'>
          <Text size='sm'>
            {invalid
              ? 'The published saga data does not match the required structure.'
              : 'We could not load the Saga Tracker data. Check your connection and try again.'}
          </Text>
          <Button size='sm' variant='light' onClick={retry}>
            Retry
          </Button>
        </Stack>
      </Alert>
    )
  } else if (initialization.data.sagas.length === 0) {
    content = <Alert color='blue'>No sagas are currently published.</Alert>
  } else {
    const activeSearch = isSearchActive(searchQuery)
    const visibleSagas = (categorizedSagas?.[activeTab] ?? []).filter((saga) =>
      activeSearch ? sagaMatchesSearch(saga, questsBySaga[saga.id] ?? [], searchQuery) : true
    )
    content = (
      <Stack gap='md'>
        {storageWarning && (
          <Alert color='yellow' title='Progress could not be saved'>
            The tracker remains usable in this tab, but browser storage is currently unavailable.
          </Alert>
        )}
        {feedback && (
          <Alert color={feedback.color} role={feedback.color === 'red' ? 'alert' : 'status'} aria-live='polite'>
            {feedback.message}
          </Alert>
        )}
        <Tabs
          value={view}
          onChange={(value) => {
            setView(value === 'session' ? 'session' : 'progress')
          }}
          keepMounted={false}
        >
          <Tabs.List aria-label='Saga Tracker views'>
            <Tabs.Tab value='progress' leftSection={<IconListCheck size={17} aria-hidden />}>
              Saga progress
            </Tabs.Tab>
            <Tabs.Tab value='session' leftSection={<IconRoute size={17} aria-hidden />}>
              Session planner
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value='progress' pt='md'>
            <Tabs value={activeTab} onChange={changeTab} keepMounted={false}>
              <Tabs.List grow aria-label='Saga categories'>
                <Tabs.Tab value='heroic'>Heroic</Tabs.Tab>
                <Tabs.Tab value='epic'>Epic</Tabs.Tab>
                <Tabs.Tab value='legendary'>Legendary</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value={activeTab} pt='md'>
                <SagaList
                  key={searchQuery.trim().toLocaleLowerCase()}
                  sagas={visibleSagas}
                  questsBySaga={questsBySaga}
                  sagaStatus={effectiveSagaStatus}
                  questDoneAt={questDoneAt}
                  turnedInAt={turnedInAt}
                  expandedSagaIds={expandedSagaIds}
                  query={searchQuery}
                  onToggleExpanded={toggleExpanded}
                  onToggleSaga={(sagaId, checked) => {
                    const now = Date.now()
                    setQuestDoneAt((current) => toggleSagaQuests(sagaId, current, questsBySaga[sagaId] ?? [], checked, now, turnedInAt))
                  }}
                  onToggleTurnedIn={(sagaId, checked) => {
                    const next = toggleTurnedIn(sagaStatus, turnedInAt, sagaId, checked, runCutoff(sagaId))
                    setSagaStatus(next.sagaStatus)
                    setTurnedInAt(next.turnedInAt)
                  }}
                  onToggleQuest={(quest, checked) => {
                    setQuestCompletion(quest.id, checked ? questCompletionTime(quest, turnedInAt, Date.now()) : undefined)
                  }}
                  onNewRun={(sagaId) => {
                    const next = startNewRun(sagaStatus, turnedInAt, sagaId, runCutoff(sagaId))
                    setSagaStatus(next.sagaStatus)
                    setTurnedInAt(next.turnedInAt)
                  }}
                />
              </Tabs.Panel>
            </Tabs>
          </Tabs.Panel>
          <Tabs.Panel value='session' pt='md'>
            <SagaSessionPlanner data={initialization.data} progress={progress} onQuestUpdate={setQuestCompletion} />
          </Tabs.Panel>
        </Tabs>
      </Stack>
    )
  }

  return (
    <>
      <TrackerLayout
        title='Saga Tracker'
        description='Track your DDO saga completion.'
        guide={
          <List type='ordered' size='sm' spacing='xs'>
            <List.Item>
              In Saga progress, pick Heroic, Epic, or Legendary. Find your saga, open Show Quests, and check off
              each quest as you finish it.
            </List.Item>
            <List.Item>
              For a session that spans several sagas, add them in Session planner. The queue groups shared
              quests so you can see which runs advance more than one saga.
            </List.Item>
            <List.Item>
              After collecting the in-game reward, mark the saga Turned In. Choose New Run when you want to
              track that saga again.
            </List.Item>
          </List>
        }
        summary={
          data && view === 'progress' ? (
            <Stack gap={4}>
              <Text size='sm' fw={600}>
                {completedCount} / {data.sagas.length} completed
              </Text>
              <Progress
                aria-hidden
                size={4}
                color='teal'
                value={data.sagas.length ? (completedCount / data.sagas.length) * 100 : 0}
              />
            </Stack>
          ) : undefined
        }
        controls={controls}
        actions={actions}
      >
        {content}
      </TrackerLayout>
      <Modal
        opened={resetOpened}
        onClose={() => {
          setResetOpened(false)
        }}
        title='Reset all Saga Tracker progress?'
        centered
      >
        <Stack>
          <Text size='sm'>
            This clears every quest completion and saga cutoff. Your selected category is preserved.
          </Text>
          <Group justify='flex-end'>
            <Button
              variant='default'
              onClick={() => {
                setResetOpened(false)
              }}
            >
              Cancel
            </Button>
            <Button
              color='red'
              onClick={() => {
                if (data) {
                  replaceProgress.current = true
                  ++importRequest.current
                  if (importInputRef.current) importInputRef.current.value = ''
                  const reset = resetProgress(data.sagas)
                  setSagaStatus(reset.sagaStatus)
                  setQuestDoneAt(reset.questDoneAt)
                  setTurnedInAt(reset.turnedInAt)
                  setFeedback({ color: 'green', message: 'Saga Tracker progress was reset.' })
                }
                setResetOpened(false)
              }}
            >
              Reset Progress
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}

export default SagaTrackerPage
