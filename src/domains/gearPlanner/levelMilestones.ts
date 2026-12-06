import type { GearPlannerItem } from './gearPlanner.types'
import { gearPlannerMaximumLevel, gearPlannerMinimumLevel, type GearPlannerSetup } from './setups'

export const milestoneStorageKey = 'yourddo:gear-planner:level-milestones:v1'

export interface Milestone {
  level: number
  setupId: string
}

export const validLevel = (level: unknown): level is number =>
  typeof level === 'number' &&
  Number.isInteger(level) &&
  level >= gearPlannerMinimumLevel &&
  level <= gearPlannerMaximumLevel

export function readMilestones(raw: string | undefined): Milestone[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(value)) return []
    const parsed = new Map<number, Milestone>()
    for (const entry of value as unknown[]) {
      if (
        entry &&
        typeof entry === 'object' &&
        'level' in entry &&
        validLevel(entry.level) &&
        'setupId' in entry &&
        typeof entry.setupId === 'string'
      )
        parsed.set(entry.level, { level: entry.level, setupId: entry.setupId })
    }
    return [...parsed.values()].sort((a, b) => a.level - b.level)
  } catch {
    return []
  }
}

export function milestoneItemLevel(setup: GearPlannerSetup, item: GearPlannerItem) {
  return Math.max(
    setup.essenceCrafting[item.id]?.minimumLevel ?? item.minimumLevel,
    item.absoluteMinimumLevel ?? 0,
    ...Object.values(setup.slottedAugments[item.id] ?? {}).map(augment => augment.minLevel)
  )
}
