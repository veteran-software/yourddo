import { canonicalQuestId, canonicalSagaId } from './withCompatibleSagaIds'
import type { QuestDefinition, SagaDefinition, SagaTrackerProgress, TimestampMap } from './sagaTracker.types.ts'
import { buildProgress, progressItems, type StoredSagaItem } from './storage.ts'

export const BACKUP_FILENAME = 'yourddo-saga-backup.json'

export interface SagaTrackerBackup {
  version: 2
  items: StoredSagaItem[]
  questDoneAt: TimestampMap
  turnedInAt: TimestampMap
}

export class InvalidSagaTrackerBackupError extends Error {
  constructor(message: string) {
    super(`Invalid Saga Tracker backup: ${message}`)
    this.name = 'InvalidSagaTrackerBackupError'
  }
}

export const createBackup = (sagas: readonly SagaDefinition[], progress: SagaTrackerProgress): SagaTrackerBackup => ({
  version: 2,
  items: progressItems(sagas, progress.sagaStatus),
  questDoneAt: { ...progress.questDoneAt },
  turnedInAt: { ...progress.turnedInAt }
})

const parseTimestamps = (value: unknown, label: string): TimestampMap => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidSagaTrackerBackupError(`${label} must be an object`)
  }
  const timestamps: TimestampMap = {}
  for (const [id, timestamp] of Object.entries(value)) {
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < 0) {
      throw new InvalidSagaTrackerBackupError(`${label} must contain finite non-negative numbers`)
    }
    timestamps[id] = timestamp
  }
  return timestamps
}

export const parseBackup = (value: unknown, sagas: readonly SagaDefinition[], quests: readonly QuestDefinition[]) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidSagaTrackerBackupError('payload must be an object')
  }
  const backup = value as Record<string, unknown>
  if (backup.version !== 2) throw new InvalidSagaTrackerBackupError('version must be exactly 2')
  if (!Array.isArray(backup.items)) throw new InvalidSagaTrackerBackupError('items must be an array')
  const items = backup.items.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new InvalidSagaTrackerBackupError('every item must be an object')
    }
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string') throw new InvalidSagaTrackerBackupError('item IDs must be strings')
    if (typeof item.completed !== 'boolean' || typeof item.turnedIn !== 'boolean') {
      throw new InvalidSagaTrackerBackupError('saga completion and turn-in statuses must be booleans')
    }
    const { runStartedAt } = item
    if (
      runStartedAt !== undefined &&
      (typeof runStartedAt !== 'number' || !Number.isFinite(runStartedAt) || runStartedAt < 0)
    ) {
      throw new InvalidSagaTrackerBackupError('runStartedAt must be a finite non-negative number')
    }
    return {
      id: item.id,
      completed: item.completed,
      turnedIn: item.turnedIn,
      ...(runStartedAt !== undefined && { runStartedAt })
    }
  })

  const questDoneAt = parseTimestamps(backup.questDoneAt, 'questDoneAt')
  const turnedInAt = parseTimestamps(backup.turnedInAt, 'turnedInAt')
  const sagaIds = new Set(sagas.map(({ id }) => id))
  const questIds = new Set(quests.map(({ id }) => id))
  const sagaRecords = [...items.map(({ id }) => id), ...Object.keys(turnedInAt)]
  const questRecords = Object.keys(questDoneAt)
  const total = sagaRecords.length + questRecords.length
  const matched =
    sagaRecords.filter((id) => sagaIds.has(canonicalSagaId(id))).length +
    questRecords.filter((id) => questIds.has(canonicalQuestId(id))).length
  if (!total) throw new InvalidSagaTrackerBackupError('The file contains no progress records. Your progress was kept.')
  if (!matched)
    throw new InvalidSagaTrackerBackupError(
      '0 of ' + String(total) + ' records match the current catalog. Your progress was kept.'
    )
  return { progress: buildProgress(sagas, quests, items, questDoneAt, turnedInAt), matched, total }
}

export const downloadBackup = (backup: SagaTrackerBackup): void => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = BACKUP_FILENAME
  link.click()
  URL.revokeObjectURL(url)
}
