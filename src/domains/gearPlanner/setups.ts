import type { ImportedCharacter } from './importedCharacter'
import { canExchangeAugments, type LoadoutSocket } from './augmentSockets'
import { enabledOwners, slotOwner } from './character'
import { getGearPlannerBaseAugmentSlots } from './augments'
import { gearCraftGroups, applyGearCraft, craftStageOrder, type GearCraftingData } from './crafting.ts'
import type { EssenceCraftingData } from '../essenceCrafting/essenceCrafting.types.ts'
import { createGearPlannerEssenceCraftingConfiguration, isEssenceCraftedGearPlannerItem } from './essenceCrafting.ts'
import type { GearPlannerAugment, GearPlannerCurse, GearPlannerFiligree, GearPlannerItem } from './gearPlanner.types.ts'
import type { GearPlannerSlot } from './gearPlanner.types'
import { defaultCharacter, type CharacterSettings } from './character'
import {
  createEmptyGearPlannerSelectionState,
  equipGearPlannerItemInSelection,
  type GearPlannerEssenceCraftingUpdate,
  type GearPlannerSelectionState,
  setGearPlannerEssenceCraftingConfiguration,
  setGearPlannerItemReforgingState,
  sanitizeGearPlannerSlottedAugments,
  setGearPlannerSlottedAugment,
  setGearPlannerSlottedCurse,
  setGearPlannerSlottedFiligree,
  setGearPlannerUnlockedFiligreeSlots
} from './planner.ts'
import type {
  GearPlannerReforgingData,
  GearPlannerReforgingStage,
  GearPlannerReforgingStageState
} from './reforging.ts'
import { getEffectiveGearPlannerAugmentSlots } from './reforging.ts'

export const gearPlannerMinimumLevel = 1
export const gearPlannerMaximumLevel = 36

export interface GearPlannerSetup extends GearPlannerSelectionState {
  troveServer?: string
  importedCharacter?: ImportedCharacter
  character: CharacterSettings
  id: string
  name: string
  minimumLevel: number
  maximumLevel: number
}

export interface GearPlannerSetupsState {
  setups: readonly GearPlannerSetup[]
  activeSetupId: string
}

export const createGearPlannerSetup = (id: string, name: string): GearPlannerSetup => ({
  id,
  name,
  character: defaultCharacter(),
  minimumLevel: gearPlannerMinimumLevel,
  maximumLevel: gearPlannerMaximumLevel,
  ...createEmptyGearPlannerSelectionState()
})

export const createDefaultGearPlannerState = (): GearPlannerSetupsState => ({
  setups: [createGearPlannerSetup('default', 'Default Setup')],
  activeSetupId: 'default'
})

export const createGearPlannerSetupId = (): string => {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
  const entropy = globalThis.crypto.getRandomValues(new Uint32Array(4))
  return 'setup-' + entropy.join('-')
}

const replaceSetup = (
  state: GearPlannerSetupsState,
  id: string,
  update: (setup: GearPlannerSetup) => GearPlannerSetup
): GearPlannerSetupsState => {
  const index = state.setups.findIndex((setup) => setup.id === id)
  if (index < 0) return state
  const previous = state.setups[index]
  const next = update(previous)
  if (next === previous) return state
  return { ...state, setups: state.setups.map((setup, current) => (current === index ? next : setup)) }
}

export const activeGearPlannerSetup = (state: GearPlannerSetupsState): GearPlannerSetup =>
  state.setups.find((setup) => setup.id === state.activeSetupId) ?? state.setups[0]

export const selectGearPlannerSetup = (state: GearPlannerSetupsState, id: string): GearPlannerSetupsState =>
  state.setups.some((setup) => setup.id === id) && id !== state.activeSetupId ? { ...state, activeSetupId: id } : state

export const addGearPlannerSetup = (
  state: GearPlannerSetupsState,
  id: string,
  name = `New Setup ${String(state.setups.length + 1)}`
): GearPlannerSetupsState => {
  if (!id.trim() || state.setups.some((setup) => setup.id === id)) return state
  const setup = createGearPlannerSetup(id, name)
  return { setups: [...state.setups, setup], activeSetupId: setup.id }
}

export function nextSetupName(setups: readonly GearPlannerSetup[], base: string) {
  const names = new Set(setups.map((setup) => setup.name))
  let name = base
  let suffix = 2
  while (names.has(name)) {
    name = `${base} ${String(suffix)}`
    suffix += 1
  }
  return name
}

export function duplicateGearPlannerSetup(state: GearPlannerSetupsState, id: string): GearPlannerSetupsState {
  const source = activeGearPlannerSetup(state)
  const name = nextSetupName(state.setups, source.name + ' copy')
  const copy = { ...source, id, name }
  return { setups: [...state.setups, copy], activeSetupId: id }
}

export const renameGearPlannerSetup = (
  state: GearPlannerSetupsState,
  id: string,
  name: string
): GearPlannerSetupsState => {
  const trimmed = name.trim()
  return trimmed ? replaceSetup(state, id, (setup) => ({ ...setup, name: trimmed })) : state
}

export const deleteGearPlannerSetup = (state: GearPlannerSetupsState, id: string): GearPlannerSetupsState => {
  if (state.setups.length <= 1 || !state.setups.some((setup) => setup.id === id)) return state
  const setups = state.setups.filter((setup) => setup.id !== id)
  return { setups, activeSetupId: state.activeSetupId === id ? setups[0].id : state.activeSetupId }
}

export const clearGearPlannerSetup = (state: GearPlannerSetupsState, id: string): GearPlannerSetupsState =>
  replaceSetup(state, id, (setup) => createGearPlannerSetup(setup.id, setup.name))

export const updateGearPlannerSetupLevels = (
  state: GearPlannerSetupsState,
  id: string,
  update: Partial<Pick<GearPlannerSetup, 'minimumLevel' | 'maximumLevel'>>
): GearPlannerSetupsState =>
  replaceSetup(state, id, (setup) => {
    let minimumLevel = Math.max(
      gearPlannerMinimumLevel,
      Math.min(gearPlannerMaximumLevel, update.minimumLevel ?? setup.minimumLevel)
    )
    let maximumLevel = Math.max(
      gearPlannerMinimumLevel,
      Math.min(gearPlannerMaximumLevel, update.maximumLevel ?? setup.maximumLevel)
    )
    if (minimumLevel > maximumLevel) {
      if (update.minimumLevel !== undefined && update.maximumLevel === undefined) maximumLevel = minimumLevel
      else minimumLevel = maximumLevel
    }
    return minimumLevel === setup.minimumLevel && maximumLevel === setup.maximumLevel
      ? setup
      : { ...setup, minimumLevel, maximumLevel }
  })

export const equipGearPlannerSetupItem = (
  state: GearPlannerSetupsState,
  slot: GearPlannerSlot,
  item: GearPlannerItem | null,
  essenceData?: EssenceCraftingData
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = equipGearPlannerItemInSelection(setup, slot, item)
    if (selection === setup) return setup
    const next = { ...setup, ...selection }
    return item && essenceData && isEssenceCraftedGearPlannerItem(item) && setup.equipment[slot]?.id !== item.id
      ? {
          ...next,
          essenceCrafting: {
            ...next.essenceCrafting,
            [item.id]: createGearPlannerEssenceCraftingConfiguration(essenceData, setup.minimumLevel)
          }
        }
      : next
  })

export const setGearPlannerSetupAugment = (
  state: GearPlannerSetupsState,
  itemId: string,
  slotIndex: number,
  augment: GearPlannerAugment | null,
  reforgingData?: GearPlannerReforgingData
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const item = Object.values(setup.equipment).find((equipped): equipped is GearPlannerItem => equipped?.id === itemId)
    const augmentSlots =
      item && reforgingData
        ? getEffectiveGearPlannerAugmentSlots(item, setup.reforging[itemId], reforgingData)
        : undefined
    const selection = setGearPlannerSlottedAugment(setup, itemId, slotIndex, augment, augmentSlots)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export function exchangeSetupAugments(
  state: GearPlannerSetupsState,
  setupId: string,
  from: LoadoutSocket,
  to: LoadoutSocket,
  data: GearPlannerReforgingData
) {
  if (state.activeSetupId !== setupId) return state
  return replaceSetup(state, setupId, (setup) => {
    const owners = enabledOwners(setup.character.classes)
    function current(socket: LoadoutSocket) {
      const item = setup.equipment[socket.item.slot]
      if (item?.id !== socket.item.id || !owners.includes(slotOwner(item.slot))) return
      const slots = getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], data)
      const slot = slots[socket.index]
      if (!slot || (setup.slottedAugments[item.id]?.[socket.index] ?? null) !== socket.augment) return
      return { ...socket, item, slot, slots }
    }
    const a = current(from),
      b = current(to)
    if (!a || !b || !canExchangeAugments(a, b)) return setup
    const first = setGearPlannerSlottedAugment(setup, a.item.id, a.index, b.augment, a.slots)
    const next = setGearPlannerSlottedAugment(first, b.item.id, b.index, a.augment, b.slots)
    return { ...setup, ...next }
  })
}

export const setGearPlannerSetupReforgingState = (
  state: GearPlannerSetupsState,
  itemId: string,
  stage: GearPlannerReforgingStage,
  update: GearPlannerReforgingStageState | null,
  data: GearPlannerReforgingData
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = setGearPlannerItemReforgingState(setup, itemId, stage, update, data)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export const setGearPlannerSetupFiligree = (
  state: GearPlannerSetupsState,
  itemId: string,
  slotIndex: number,
  filigree: GearPlannerFiligree | null
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = setGearPlannerSlottedFiligree(setup, itemId, slotIndex, filigree)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export const setGearPlannerSetupCurse = (
  state: GearPlannerSetupsState,
  itemId: string,
  curseId: string | null,
  curses: readonly GearPlannerCurse[]
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = setGearPlannerSlottedCurse(setup, itemId, curseId, curses)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export const setGearPlannerSetupUnlockedFiligreeSlots = (
  state: GearPlannerSetupsState,
  itemId: string,
  count: number
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = setGearPlannerUnlockedFiligreeSlots(setup, itemId, count)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export const setGearPlannerSetupEssenceCraftingConfiguration = (
  state: GearPlannerSetupsState,
  itemId: string,
  update: GearPlannerEssenceCraftingUpdate,
  data: EssenceCraftingData
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const selection = setGearPlannerEssenceCraftingConfiguration(setup, itemId, update, data)
    return selection === setup ? setup : { ...setup, ...selection }
  })

export const setGearPlannerSetupCraft = (
  state: GearPlannerSetupsState,
  slot: GearPlannerSlot,
  itemId: string,
  system: string,
  choiceId: string | null,
  data: GearCraftingData
): GearPlannerSetupsState =>
  replaceSetup(state, state.activeSetupId, (setup) => {
    const item = setup.equipment[slot]
    if (item?.id !== itemId) return setup
    const group = gearCraftGroups(item, data).find((g) => g.system === system)
    if (!group) return setup
    const updated = applyGearCraft(item, group, choiceId, data)
    if (updated === item) return setup
    const slottedAugments =
      system === 'slave-lords-augment' || craftStageOrder(system) >= 0
        ? sanitizeGearPlannerSlottedAugments(setup.slottedAugments, updated, getGearPlannerBaseAugmentSlots(updated))
        : setup.slottedAugments
    return { ...setup, slottedAugments, equipment: { ...setup.equipment, [slot]: updated } }
  })

export const updateSetupCharacter = (state: GearPlannerSetupsState, id: string, character: CharacterSettings) =>
  replaceSetup(state, id, (setup) => ({ ...setup, character }))

export const setImportedCharacter = (
  state: GearPlannerSetupsState,
  id: string,
  importedCharacter?: ImportedCharacter
) => replaceSetup(state, id, (setup) => ({ ...setup, importedCharacter }))
