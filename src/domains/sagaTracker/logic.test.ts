import { describe, expect, it } from 'vitest'
import {
  categorizeSaga,
  getHighlightParts,
  getSagaCompletionState,
  groupQuestsBySaga,
  isSearchActive,
  questCountsForSaga,
  resetProgress,
  sagaMatchesSearch,
  startNewRun,
  toggleQuest,
  toggleSagaQuests,
  toggleTurnedIn
} from './logic.ts'
import type { QuestDefinition, SagaDefinition } from './sagaTracker.types.ts'

const sagas: SagaDefinition[] = [
  { id: 'h', name: 'Heroic Story', levelRange: '3-5', npcs: ['H'] },
  { id: 'e', name: 'Epic Story', levelRange: '20-30', npcs: ['E'] },
  { id: 'l', name: 'Legendary Story', levelRange: '31', npcs: ['L'] }
]
const quests: QuestDefinition[] = [
  { id: 'z', name: 'Zulu Quest', level: 3, sagas: ['h', 'e'] },
  { id: 'a', name: 'Alpha Quest', level: 3, sagas: ['h'] }
]

describe('Saga Tracker logic', () => {
  it('categorizes the published level-range start', () => {
    expect(categorizeSaga('19-20')).toBe('heroic')
    expect(categorizeSaga('20')).toBe('epic')
    expect(categorizeSaga('30-32')).toBe('epic')
    expect(categorizeSaga('31')).toBe('legendary')
  })

  it('groups shared quests and sorts numerically by level, then alphabetically', () => {
    const grouped = groupQuestsBySaga(sagas, [
      ...quests,
      { id: 'low', name: 'Zulu Low', level: 2, sagas: ['h'] },
      { id: 'high', name: 'Alpha High', level: 10, sagas: ['h'] }
    ])
    expect(grouped.h.map(({ id }) => id)).toEqual(['low', 'a', 'z', 'high'])
    expect(grouped.e.map(({ id }) => id)).toEqual(['z'])
  })

  it('uses strict completion-after-cutoff semantics for shared quests', () => {
    expect(questCountsForSaga('h', 'z', { z: 20 }, { h: 10 })).toBe(true)
    expect(questCountsForSaga('h', 'z', { z: 10 }, { h: 10 })).toBe(false)
    expect(questCountsForSaga('e', 'z', { z: 20 }, { e: 30 })).toBe(false)
  })

  it('derives incomplete, indeterminate, and complete saga states', () => {
    expect(getSagaCompletionState('h', quests, {}, {})).toBe('incomplete')
    expect(getSagaCompletionState('h', quests, { a: 1 }, {})).toBe('indeterminate')
    expect(getSagaCompletionState('h', quests, { a: 1, z: 1 }, {})).toBe('complete')
  })

  it('toggles quests globally and saga quests with one injected timestamp', () => {
    expect(toggleQuest({}, 'z', true, 42)).toEqual({ z: 42 })
    expect(toggleQuest({ z: 42, a: 2 }, 'z', false, 99)).toEqual({ a: 2 })
    expect(toggleSagaQuests('h', {}, quests, true, 50)).toEqual({ z: 50, a: 50 })
    expect(toggleSagaQuests('h', { z: 50, a: 50 }, quests, false, 60)).toEqual({})
  })

  it('turns in, clears turn-in, starts one new run, and resets globally', () => {
    const status = { h: { completed: true, turnedIn: false }, e: { completed: true, turnedIn: true } }
    const turnedIn = toggleTurnedIn(status, {}, 'h', true, 10)
    expect(turnedIn).toEqual({
      sagaStatus: { ...status, h: { completed: true, turnedIn: true } },
      turnedInAt: { h: 10 }
    })
    expect(toggleTurnedIn(turnedIn.sagaStatus, turnedIn.turnedInAt, 'h', false, 20).turnedInAt.h).toBe(0)
    expect(startNewRun(status, { e: 7 }, 'h', 30)).toEqual({
      sagaStatus: { ...status, h: { completed: false, turnedIn: false, runStartedAt: 30 } },
      turnedInAt: { e: 7, h: 30 }
    })
    expect(resetProgress(sagas)).toEqual({
      sagaStatus: {
        h: { completed: false, turnedIn: false },
        e: { completed: false, turnedIn: false },
        l: { completed: false, turnedIn: false }
      },
      questDoneAt: {},
      turnedInAt: {}
    })
  })

  it.each([true, false])(
    'restores only current-run quests when a turn-in is undone (explicit start: %s)',
    (explicitStart) => {
      const before = { h: { completed: true, turnedIn: false } }
      const run = explicitStart ? startNewRun(before, {}, 'h', 20) : { sagaStatus: before, turnedInAt: { h: 20 } }
      const turnedIn = toggleTurnedIn(run.sagaStatus, run.turnedInAt, 'h', true, 40)
      const undone = toggleTurnedIn(turnedIn.sagaStatus, turnedIn.turnedInAt, 'h', false, 50)
      expect(getSagaCompletionState('h', quests, { a: 10, z: 10 }, undone.turnedInAt)).toBe('incomplete')
      expect(getSagaCompletionState('h', quests, { a: 10, z: 30 }, undone.turnedInAt)).toBe('indeterminate')
      expect(questCountsForSaga('e', 'z', { z: 10 }, undone.turnedInAt)).toBe(true)
    }
  )

  it('applies the three-character threshold and matches saga or quest names', () => {
    expect(isSearchActive(' ab ')).toBe(false)
    expect(isSearchActive(' alp ')).toBe(true)
    expect(sagaMatchesSearch(sagas[0], quests, 'hero')).toBe(true)
    expect(sagaMatchesSearch(sagas[0], quests, 'alpha')).toBe(true)
    expect(sagaMatchesSearch(sagas[0], quests, 'missing')).toBe(false)
  })

  it('highlights regex-significant text safely', () => {
    expect(getHighlightParts('Quest [A+B] complete', '[a+b]')).toEqual([
      { text: 'Quest ', match: false },
      { text: '[A+B]', match: true },
      { text: ' complete', match: false }
    ])
  })
})

it('bulk completion credits only missing quests for the selected saga run', () => {
  const cutoffs = { h: 50, e: 200 }
  const updated = toggleSagaQuests('h', { z: 100 }, quests, true, 300, cutoffs)
  expect(updated).toEqual({ z: 100, a: 300 })
  expect(questCountsForSaga('e', 'z', updated, cutoffs)).toBe(false)
  expect(toggleSagaQuests('h', updated, quests, true, 400, cutoffs)).toEqual(updated)
  const newCompletion = toggleSagaQuests('e', updated, [quests[0]], true, 150, cutoffs)
  expect(newCompletion.z).toBe(201)
  expect(questCountsForSaga('h', 'z', newCompletion, cutoffs)).toBe(true)
})
