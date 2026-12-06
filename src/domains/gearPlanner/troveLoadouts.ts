import { catalogIdentity, catalogVariants, matchingVariantIds } from './troveVariants'
import {
  gearPlannerCharacterSlots,
  type GearPlannerData,
  type GearPlannerItem,
  type GearPlannerSlot
} from './gearPlanner.types'
import {
  createEmptyGearPlannerSelectionState,
  equipGearPlannerItemInSelection,
  setGearPlannerSlottedAugment,
  type GearPlannerSelectionState
} from './planner'
import { gearPlannerAugmentIdentity, isCompatibleGearPlannerAugment } from './augments'
import { applyGearCraft, gearCraftGroups } from './crafting'
import { getEffectiveGearPlannerAugmentSlots } from './reforging'
import { createGearPlannerSetup, nextSetupName, type GearPlannerSetupsState } from './setups'
import type { TroveEquippedItem } from './troveV5'

const nameKey = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()
const slotKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const slots = new Map<string, GearPlannerSlot>([
  ...gearPlannerCharacterSlots.map((slot): [string, GearPlannerSlot] => [slotKey(slot), slot]),
  ['goggles', 'Eyes'],
  ['helmet', 'Head'],
  ['necklace', 'Neck'],
  ['back', 'Cloak'],
  ['bracers', 'Wrists'],
  ['belt', 'Waist'],
  ['boots', 'Feet'],
  ['gloves', 'Hands'],
  ['finger1', 'First Finger'],
  ['finger2', 'Second Finger'],
  ['ring1', 'First Finger'],
  ['ring2', 'Second Finger'],
  ['weapon1', 'Main Hand'],
  ['weapon2', 'Off Hand'],
  ['runearm', 'Off Hand'],
  ['shield', 'Off Hand'],
  ['orb', 'Off Hand']
])

interface EquippedLoadout extends Pick<GearPlannerSelectionState, 'equipment' | 'slottedAugments'> {
  character: string
  server?: string
}

function characterKey({ character, server }: Pick<EquippedLoadout, 'character' | 'server'>) {
  const name = nameKey(character)
  return JSON.stringify(server ? [nameKey(server), name] : name)
}

function applyTroveCrafts(
  base: GearPlannerItem,
  row: TroveEquippedItem,
  data: GearPlannerData,
  report: (name: string, reason: string) => void
) {
  const baseEffects = new Set(base.source.enchantments?.map(({ name }) => nameKey(name)))
  const extraEffects = new Set(row.effectNames?.map(nameKey).filter((label) => !baseEffects.has(label)))
  const fixedBoost = base.source.enchantments?.find((effect) => effect.mythicName)?.mythicName
  const understood = new Set(row.upgrades?.filter((kind) => fixedBoost && nameKey(kind) === nameKey(fixedBoost)))
  let item = base
  for (const group of gearCraftGroups(item, data.crafting)) {
    const candidates = group.choices.flatMap((choice) => {
      const label = nameKey(choice.label)
      const heard = (row.upgrades ?? []).find((kind) => {
        if (group.system === 'mythic' && choice.mythicName) {
          const fullName = nameKey(choice.mythicName)
          return nameKey(kind) === fullName || nameKey(kind) === fullName.replace(/^mythic .+ boost /, 'mythic boost ')
        }
        return nameKey(kind) === label && !baseEffects.has(label)
      })
      // A full recipe label can identify an upgrade when the item's own effects differ from its catalog base.
      return heard || (label.length >= 5 && extraEffects.has(label)) ? [{ choice, heard }] : []
    })
    if (candidates.length !== 1) continue
    const { choice, heard } = candidates[0]
    const updated = applyGearCraft(item, group, choice.id, data.crafting)
    if (updated !== item && heard) understood.add(heard)
    item = updated
  }
  for (const label of row.upgrades ?? []) {
    if (!understood.has(label) && !nameKey(item.source.name).endsWith('(' + nameKey(label) + ')')) {
      report(row.name, 'Review upgrade ' + label)
    }
  }

  return item
}
function applyTroveModifications(
  selection: GearPlannerSelectionState,
  base: GearPlannerItem,
  row: TroveEquippedItem,
  data: GearPlannerData,
  report: (name: string, reason: string) => void
) {
  const item = applyTroveCrafts(base, row, data, report)
  let next = item === base ? selection : { ...selection, equipment: { ...selection.equipment, [item.slot]: item } }
  const sockets = getEffectiveGearPlannerAugmentSlots(item, undefined, data.reforging)
  for (const { name, socket, description } of row.slottedAugments ?? []) {
    const augments = data.augments.filter((augment) => nameKey(augment.name) === nameKey(name))
    const position = socket && slotKey(socket.replace(/augment slot$/i, '').trim())
    const compatible = sockets.flatMap((slot, index) => {
      if (next.slottedAugments[item.id]?.[index]) return []
      if (position && slotKey(slot.name ?? '') !== slotKey(socket) && slotKey(slot.augmentType) !== position) return []
      return augments
        .filter((augment) => isCompatibleGearPlannerAugment(slot, augment))
        .map((augment) => ({ augment, index }))
    })
    // Some named augments share a socket color and bonus but have different minimum levels.
    const matches = description && new Set(compatible.map(m => m.augment)).size > 1
      ? compatible.filter(({ augment }) => typeof augment.source.description === 'string' &&
          nameKey(augment.source.description) === nameKey(description))
      : compatible
    const first = matches[0]
    const socketKind = (index: number) => {
      const slot = sockets[index]
      return JSON.stringify([slot.name, slot.augmentType, slot.slotTypes?.toSorted()])
    }
    if (first && matches.every(m => m.augment === first.augment && socketKind(m.index) === socketKind(first.index))) {
      const { augment, index } = first
      next = setGearPlannerSlottedAugment(next, item.id, index, augment, sockets)
    } else {
      report(row.name, 'Review slotted augment ' + name)
    }
  }
  return next
}

function placeEquippedItems(
  matches: { row: TroveEquippedItem; choices: GearPlannerItem[] }[],
  data: GearPlannerData,
  report: (name: string, reason: string) => void
) {
  let inferredSlots = 0
  let selection = createEmptyGearPlannerSelectionState()
  for (const { row, choices } of matches) {
    const available = choices.filter(({ slot }) => !selection.equipment[slot])
    let placed = false
    for (const item of available) {
      const next = equipGearPlannerItemInSelection(selection, item.slot, item)
      if (next === selection || (selection.equipment['Off Hand'] && !next.equipment['Off Hand'])) continue
      if (available.length > 1) inferredSlots += 1
      selection = applyTroveModifications(next, item, row, data, report)
      placed = true
      break
    }
    if (!placed && !(choices.length === 1 && selection.equipment[choices[0].slot]?.id === choices[0].id)) {
      report(row.name, 'Could not place alongside the other equipped items')
    }
  }
  return { selection, inferredSlots }
}

export function resolveTroveLoadouts(equipped: readonly TroveEquippedItem[], data: GearPlannerData) {
  const equippedNames = new Set(equipped.map(({ name }) => nameKey(name)))
  const byName = Map.groupBy(
    data.items.filter(({ source }) => equippedNames.has(nameKey(source.name))),
    ({ source }) => nameKey(source.name)
  )
  const loadouts: EquippedLoadout[] = []
  const issues: string[] = []
  let inferred = 0
  for (const rows of Map.groupBy(equipped, characterKey).values()) {
    const { character, server } = rows[0]
    if (!character) {
      issues.push(...rows.map(({ name }) => name + ' · Character name unavailable'))
      continue
    }
    const report = (name: string, reason: string) => issues.push(character + ' · ' + name + ' · ' + reason)
    const matches = rows.flatMap((row) => {
      const { name, slots: reportedSlots, minimumLevel } = row
      const named = byName.get(nameKey(name)) ?? []
      const hinted = new Set(reportedSlots.flatMap((slot) => slots.get(slotKey(slot)) ?? []))
      const allowed = named.filter(
        ({ slot }) =>
          gearPlannerCharacterSlots.some((characterSlot) => characterSlot === slot) &&
          (!hinted.size || hinted.has(slot))
      )
      const levelMatches = minimumLevel === undefined ? allowed : allowed.filter((item) => item.minimumLevel === minimumLevel)
      if (allowed.length && !levelMatches.length) {
        const levels = [...new Set(allowed.map((item) => item.minimumLevel))].sort((a, b) => a - b)
        report(name, 'Trove reports ML ' + String(minimumLevel) + '. Available catalog levels: ' + levels.join(', '))
        return []
      }
      const recordMatches = row.gameItemId === undefined || !levelMatches.some((item) => item.source.catalogId !== undefined)
        ? levelMatches
        : levelMatches.filter(({ source }) => source.catalogId === row.gameItemId || source.baseItemId === row.gameItemId)
      if (levelMatches.length && !recordMatches.length) {
        report(name, 'Game item record does not match the catalog')
        return []
      }
      const ids = matchingVariantIds(catalogVariants(recordMatches), row.effectNames)
      const candidates = recordMatches.filter(item => ids.includes(catalogIdentity(item)))
      if (new Set(candidates.map(catalogIdentity)).size !== 1) {
        report(
          name,
          candidates.length
            ? 'Multiple catalog matches'
            : named.length
              ? 'No compatible equipment slot'
              : 'Item not found in the catalog'
        )
        return []
      }
      const bySlot = new Map(candidates.map((item) => [item.slot, item]))
      const choices = gearPlannerCharacterSlots.flatMap((slot) => bySlot.get(slot) ?? [])
      return [{ row, choices }]
    })
    const slotOrder = (item: GearPlannerItem) => gearPlannerCharacterSlots.findIndex((slot) => slot === item.slot)
    matches.sort((a, b) => a.choices.length - b.choices.length || slotOrder(a.choices[0]) - slotOrder(b.choices[0]))
    const { selection, inferredSlots } = placeEquippedItems(matches, data, report)
    inferred += inferredSlots
    if (gearPlannerCharacterSlots.some((slot) => selection.equipment[slot])) {
      loadouts.push({ character, server, equipment: selection.equipment, slottedAugments: selection.slottedAugments })
    }
  }
  return { loadouts, issues, inferred }
}

export function addTroveLoadouts(
  state: GearPlannerSetupsState,
  loadouts: readonly (EquippedLoadout & { id: string })[]
): GearPlannerSetupsState {
  const setups = [...state.setups]
  let activeSetupId: string | undefined
  for (const { character, server, equipment, slottedAugments, id } of loadouts) {
    const prefix = 'trove-equipped:' + characterKey({ character, server }) + ':'
    const existing = setups.find(
      (setup) =>
        setup.id.startsWith(prefix) &&
        gearPlannerCharacterSlots.every((slot) => {
          const left = setup.equipment[slot]
          const right = equipment[slot]
          if (!left || !right) return left === right
          const crafts = (item: GearPlannerItem) =>
            item.crafts
              ?.map(({ system, id: choiceId }) => system + ':' + choiceId)
              .sort()
              .join('|') ?? ''
          const augments = (record: GearPlannerSelectionState['slottedAugments'], item: GearPlannerItem) =>
            Object.entries(record[item.id] ?? {}).map(([index, augment]) => [
              index,
              gearPlannerAugmentIdentity(augment)
            ])
          return (
            left.id === right.id &&
            crafts(left) === crafts(right) &&
            JSON.stringify(augments(setup.slottedAugments, left)) === JSON.stringify(augments(slottedAugments, right))
          )
        })
    )
    if (existing) {
      activeSetupId ??= existing.id
      continue
    }
    const name = ['Equipped', character, server].filter(Boolean).join(' · ')
    const setup = createGearPlannerSetup(prefix + id, nextSetupName(setups, name))
    setups.push({ ...setup, troveServer: server, equipment, slottedAugments })
    activeSetupId ??= setup.id
  }
  if (!activeSetupId || (setups.length === state.setups.length && activeSetupId === state.activeSetupId)) return state
  return { setups, activeSetupId }
}
