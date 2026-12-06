import { getSagaCompletionState, groupQuestsBySaga, toggleQuest } from './logic'
import { createStore, getMany, setMany } from 'idb-keyval'
import {
  canonicalQuestId,
  canonicalSagaId,
  withCompatibleQuestIds,
  withCompatibleSagaIds
} from './withCompatibleSagaIds.ts'
import type {
  QuestDefinition,
  SagaDefinition,
  SagaStatus,
  SagaStatusMap,
  SagaTrackerProgress,
  TimestampMap
} from './sagaTracker.types.ts'

export const SAGA_ITEMS_KEY = 'items'
export const QUEST_DONE_AT_KEY = 'questDoneAt'
export const TURNED_IN_AT_KEY = 'turnedInAt'
export const LOCAL_ITEMS_KEY = 'yourddo:saga-tracker:v2'
export const LOCAL_QUESTS_KEY = 'yourddo:saga-tracker:quests:v1'
export const LOCAL_TURNED_IN_KEY = 'yourddo:saga-tracker:turnedInAt:v1'
const PENDING_PROGRESS_KEY = 'yourddo:saga-tracker:pending-progress:v1'
export const ACTIVE_TAB_KEY = 'yourddo:saga-tracker:activeTab:v1'

export interface StoredSagaItem extends SagaStatus {
  id: string
}

interface StorageDriver {
  getValues: (keys: string[]) => Promise<unknown[]>
  setValues: (entries: [string, unknown][]) => Promise<void>
}

const store = createStore('yourddo-db', 'saga-tracker')
const defaultDriver: StorageDriver = {
  getValues: (keys) => getMany(keys, store),
  setValues: (entries) => setMany(entries, store)
}

const safeLocalRead = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as unknown) : undefined
  } catch {
    return undefined
  }
}

const safeLocalWrite = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const parseItems = (value: unknown): StoredSagaItem[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items: StoredSagaItem[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.completed !== 'boolean' || typeof item.turnedIn !== 'boolean') {
      continue
    }
    items.push({
      id: item.id,
      completed: item.completed,
      turnedIn: item.turnedIn,
      ...(typeof item.runStartedAt === 'number' &&
        Number.isFinite(item.runStartedAt) &&
        item.runStartedAt >= 0 && { runStartedAt: item.runStartedAt })
    })
  }
  return items
}

function parseLegacyTimestamps(values: unknown[], legacyField: string): TimestampMap {
  const result: TimestampMap = {}
  for (const entry of values) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    const timestamp = item[legacyField]
    if (typeof item.id === 'string' && typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp >= 0) {
      result[item.id] = timestamp
    }
  }
  return result
}

const parseTimestampMap = (value: unknown, legacyField?: string): TimestampMap | undefined => {
  if (Array.isArray(value) && legacyField) return parseLegacyTimestamps(value, legacyField)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const result: TimestampMap = {}
  for (const [id, timestamp] of Object.entries(value)) {
    if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp >= 0) result[id] = timestamp
  }
  return result
}

export const buildProgress = (
  sagas: readonly SagaDefinition[],
  quests: readonly QuestDefinition[],
  items: StoredSagaItem[] | undefined,
  questDoneAt: TimestampMap | undefined,
  turnedInAt: TimestampMap | undefined
): SagaTrackerProgress => {
  const statusById = withCompatibleSagaIds(Object.fromEntries((items ?? []).map(({ id, ...status }) => [id, status])))
  const sagaStatus: SagaStatusMap = Object.fromEntries(
    sagas.map(({ id }) => [id, statusById[id] ?? { completed: false, turnedIn: false }])
  )
  const questIds = new Set(quests.map(({ id }) => id))
  const sagaIds = new Set(sagas.map(({ id }) => id))
  return {
    sagaStatus,
    questDoneAt: Object.fromEntries(
      Object.entries(withCompatibleQuestIds(questDoneAt ?? {})).filter(([id]) => questIds.has(id))
    ),
    turnedInAt: Object.fromEntries(
      Object.entries(withCompatibleSagaIds(turnedInAt ?? {})).filter(([id]) => sagaIds.has(id))
    )
  }
}

export interface LoadProgressResult {
  progress: SagaTrackerProgress
  storageAvailable: boolean
}

export const requestPersistentStorage = async (): Promise<void> => {
  try {
    await navigator.storage.persist()
  } catch {
    // Persistence is an optional browser optimization.
  }
}

export const loadProgress = async (
  sagas: readonly SagaDefinition[],
  quests: readonly QuestDefinition[],
  driver: StorageDriver = defaultDriver,
  requestPersistence = true
): Promise<LoadProgressResult> => {
  const pending = safeLocalRead(PENDING_PROGRESS_KEY)
  if (
    pending &&
    typeof pending === 'object' &&
    'items' in pending &&
    'questDoneAt' in pending &&
    'turnedInAt' in pending
  ) {
    const items = parseItems(pending.items)
    const questDoneAt = parseTimestampMap(pending.questDoneAt)
    const turnedInAt = parseTimestampMap(pending.turnedInAt)
    if (items && questDoneAt && turnedInAt) {
      return { progress: buildProgress(sagas, quests, items, questDoneAt, turnedInAt), storageAvailable: true }
    }
  }

  if (requestPersistence) await requestPersistentStorage()
  let idbValues: unknown[]
  let storageAvailable = true
  try {
    idbValues = await driver.getValues([SAGA_ITEMS_KEY, QUEST_DONE_AT_KEY, TURNED_IN_AT_KEY])
  } catch {
    storageAvailable = false
    idbValues = [undefined, undefined, undefined]
  }

  const storedItems = parseItems(idbValues[0])
  const storedQuests = parseTimestampMap(idbValues[1])
  const storedCutoffs = parseTimestampMap(idbValues[2])
  const items = storedItems ?? parseItems(safeLocalRead(LOCAL_ITEMS_KEY))
  const questDoneAt = storedQuests ?? parseTimestampMap(safeLocalRead(LOCAL_QUESTS_KEY), 'lastDoneAt')
  const turnedInAt = storedCutoffs ?? parseTimestampMap(safeLocalRead(LOCAL_TURNED_IN_KEY), 'turnedInAt')
  const progress = buildProgress(sagas, quests, items, questDoneAt, turnedInAt)
  const restoredLocal = items !== storedItems || questDoneAt !== storedQuests || turnedInAt !== storedCutoffs
  const hasLegacySagaItems = items?.some(({ id }) => canonicalSagaId(id) !== id) ?? false
  const hasLegacyIds =
    hasLegacySagaItems ||
    Object.keys(questDoneAt ?? {}).some((id) => canonicalQuestId(id) !== id) ||
    Object.keys(turnedInAt ?? {}).some((id) => canonicalSagaId(id) !== id)
  if (restoredLocal || hasLegacyIds) {
    const saved = await writeProgress(sagas, progress, driver)
    storageAvailable = storageAvailable && saved
  }
  return { progress, storageAvailable }
}

export const progressItems = (sagas: readonly SagaDefinition[], sagaStatus: Readonly<SagaStatusMap>) =>
  sagas.map(({ id }) => ({ id, ...(sagaStatus[id] ?? { completed: false, turnedIn: false }) }))

const writeProgress = async (
  sagas: readonly SagaDefinition[],
  progress: SagaTrackerProgress,
  driver: StorageDriver = defaultDriver
): Promise<boolean> => {
  const items = progressItems(sagas, progress.sagaStatus)
  // Keep a synchronous snapshot until the matching IndexedDB transaction has committed.
  const previousPending = safeLocalRead(PENDING_PROGRESS_KEY)
  const pending = { items, questDoneAt: progress.questDoneAt, turnedInAt: progress.turnedInAt }
  const pendingSaved = safeLocalWrite(PENDING_PROGRESS_KEY, pending)
  safeLocalWrite(LOCAL_ITEMS_KEY, items)
  safeLocalWrite(
    LOCAL_QUESTS_KEY,
    Object.entries(progress.questDoneAt).map(([id, lastDoneAt]) => ({ id, lastDoneAt }))
  )
  safeLocalWrite(
    LOCAL_TURNED_IN_KEY,
    Object.entries(progress.turnedInAt).map(([id, turnedInAt]) => ({ id, turnedInAt }))
  )
  try {
    await driver.setValues([
      [SAGA_ITEMS_KEY, items],
      [QUEST_DONE_AT_KEY, progress.questDoneAt],
      [TURNED_IN_AT_KEY, progress.turnedInAt]
    ])
  } catch {
    return pendingSaved
  }
  try {
    const written = pendingSaved ? pending : previousPending
    if (localStorage.getItem(PENDING_PROGRESS_KEY) === JSON.stringify(written)) {
      localStorage.removeItem(PENDING_PROGRESS_KEY)
    }
  } catch {
    // IndexedDB has committed even if localStorage cannot be accessed to clear the snapshot.
  }
  return true
}

function mergeEdits<T>(before: Record<string, T>, after: Record<string, T>, stored: Record<string, T>) {
  const merged = new Map(Object.entries(stored))
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[id]) === JSON.stringify(after[id])) continue
    if (Object.hasOwn(after, id)) merged.set(id, after[id])
    else merged.delete(id)
  }
  return Object.fromEntries(merged)
}

function sameRun(left: SagaTrackerProgress, right: SagaTrackerProgress, id: string) {
  return left.sagaStatus[id]?.turnedIn === right.sagaStatus[id]?.turnedIn &&
    left.sagaStatus[id]?.runStartedAt === right.sagaStatus[id]?.runStartedAt &&
    left.turnedInAt[id] === right.turnedInAt[id]
}

function mergeQuestCompletions(
  before: TimestampMap,
  after: TimestampMap,
  latest: TimestampMap,
  onConflict?: (id: string, stored: number | undefined) => void
) {
  let questDoneAt = mergeEdits(before, after, latest)
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const previous = before[id]
    const next = after[id]
    const stored = latest[id]
    if (next === previous || stored === previous || stored === next) continue
    // Undo only the completion originally seen. Concurrent completions keep the latest time.
    if (next === undefined || (previous !== undefined && next < previous) || (stored !== undefined && stored > next)) {
      questDoneAt = toggleQuest(questDoneAt, id, stored !== undefined, stored ?? 0)
      onConflict?.(id, stored)
    }
  }
  return questDoneAt
}

export function saveProgress(
  sagas: readonly SagaDefinition[],
  progress: SagaTrackerProgress,
  driver: StorageDriver = defaultDriver,
  edit?: {
    before: SagaTrackerProgress
    quests: readonly QuestDefinition[]
    onRunConflict?: (id: string, stored: SagaStatus | undefined, cutoff: number | undefined) => void
    onQuestConflict?: (id: string, stored: number | undefined) => void
  }
) {
  async function commit() {
    if (!edit) return writeProgress(sagas, progress, driver)
    const { before, quests } = edit
    const { progress: latest } = await loadProgress(sagas, quests, driver, false)
    const questDoneAt = mergeQuestCompletions(before.questDoneAt, progress.questDoneAt, latest.questDoneAt, edit.onQuestConflict)
    const turnedInAt: TimestampMap = {}
    const sagaStatus = { ...latest.sagaStatus }
    const grouped = groupQuestsBySaga(sagas, quests)
    for (const { id } of sagas) {
      const previous = before.sagaStatus[id]
      const next = progress.sagaStatus[id]
      const runEdited = !sameRun(before, progress, id)
      const conflict = runEdited && !sameRun(before, latest, id) && !sameRun(progress, latest, id)
      if (conflict) edit.onRunConflict?.(id, latest.sagaStatus[id], latest.turnedInAt[id])
      const run = runEdited && !conflict ? progress : latest
      const cutoff = run.turnedInAt[id]
      if (cutoff !== undefined) turnedInAt[id] = cutoff
      const manualStatus = previous?.completed === next?.completed ? latest.sagaStatus[id] : next
      const completed = grouped[id].length
        ? getSagaCompletionState(id, grouped[id], questDoneAt, turnedInAt) === 'complete'
        : (manualStatus?.completed ?? false)
      sagaStatus[id] = { turnedIn: false, ...run.sagaStatus[id], completed }
    }
    return writeProgress(sagas, { questDoneAt, sagaStatus, turnedInAt }, driver)
  }
  return navigator.locks ? navigator.locks.request(LOCAL_ITEMS_KEY, commit) : commit()
}

export const readActiveTab = (): 'heroic' | 'epic' | 'legendary' => {
  try {
    const value = localStorage.getItem(ACTIVE_TAB_KEY)
    return value === 'epic' || value === 'legendary' ? value : 'heroic'
  } catch {
    return 'heroic'
  }
}

export const writeActiveTab = (value: string): void => {
  try {
    localStorage.setItem(ACTIVE_TAB_KEY, value)
  } catch {
    // The selected tab remains available in memory.
  }
}
