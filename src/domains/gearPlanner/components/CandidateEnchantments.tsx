import { compoundSummary } from '../compoundEnchantments'
import CompoundEnchantment from './CompoundEnchantment'
import { keyedEntries } from '../../../shared/ui/keyedEntries'
import type { createCandidateComparison } from '../finding'
import { matchesGearEffect, statFamily } from '../finding'
import type { GearPlannerEffect, GearPlannerItem } from '../gearPlanner.types'
import classes from '../../../shared/layout/PlannerWorkspace.module.css'

interface Props {
  item: GearPlannerItem
  label?: string
  otherDestination?: GearPlannerItem
  comparison?: ReturnType<typeof createCandidateComparison>
  exact?: boolean
  query?: string
  bonusType?: string | null
}

function comparisonNote(comparison: Props['comparison'], item: GearPlannerItem, effect: GearPlannerEffect) {
  const result = comparison?.compareEffect(item, effect)
  if (!result?.isConflict) return { note: '', upgrade: false }
  let status = 'Matches equipped'
  if (result.isUpgrade) status = 'Upgrade from'
  else if (result.isOverpowered) status = 'Below equipped'
  return { note: [status, result.currentModifier].filter((part) => part != null).join(' '), upgrade: result.isUpgrade }
}

export default function CandidateEnchantments({
  item,
  label = `${item.source.name} enchantments`,
  otherDestination,
  comparison,
  query = '',
  bonusType = null,
  exact = false
}: Readonly<Props>) {
  const effects = item.source.enchantments
  if (!effects?.length) return null
  const groups = Map.groupBy(effects, (effect) => effect.compound ?? String(effect.bonus ?? '').trim())
  return (
    <fieldset className={classes.statSheet} aria-label={label}>
      {[...groups].map(([bonus, group], bandIndex) => {
        const stats = keyedEntries(group).map(({ key, value: effect }) => {
          const first = comparisonNote(comparison, item, effect)
          const second = otherDestination ? comparisonNote(comparison, otherDestination, effect) : first
          const note =
            otherDestination && second.note !== first.note
              ? [first.note && item.slot + ': ' + first.note, second.note && otherDestination.slot + ': ' + second.note]
                  .filter(Boolean)
                  .join(' · ')
              : first.note
          const family = effect.modifier != null ? statFamily.exec(effect.name) : null
          return {
            effect,
            familyName: family?.[1],
            scope: family?.[2],
            key: family ? JSON.stringify([family[1], effect.modifier, note]) : key,
            effectKey: key,
            note,
            upgrade: (!first.note || first.upgrade) && (!second.note || second.upgrade),
            matched: Boolean(query || bonusType) && matchesGearEffect(effect, query, bonusType, exact)
          }
        })
        if (typeof bonus !== 'string') {
          const summary = compoundSummary(bonus.name, group)
          return (
            <div key={String(bandIndex) + bonus.name} className={classes.bonusBand}>
              <div className={classes.bandLabel}>{summary.bonus}</div>
              <details className={classes.compoundDetails}>
                <summary className={classes.statRow}>
                  <strong>{stats.some((stat) => stat.matched) ? <mark>{summary.label}</mark> : summary.label}</strong>
                  <span>{summary.value}</span>
                </summary>
                <CompoundEnchantment
                  entries={stats}
                  render={({ matched, note, upgrade }, detail) => (
                    <>
                      {matched ? <mark>{detail}</mark> : detail}
                      {note && <small data-upgrade={upgrade}>{note}</small>}
                    </>
                  )}
                />
              </details>
            </div>
          )
        }
        return (
          <div key={bonus} className={classes.bonusBand}>
            <div className={classes.bandLabel}>{bonus || 'Effects'}</div>
            <dl className={classes.statRows} aria-label={bonus || 'Effects'}>
              {[...Map.groupBy(stats, (stat) => stat.key)].map(([key, entries]) => {
                const first = entries[0]
                const grouped = entries.length > 1
                const name = grouped && first.familyName ? first.familyName : first.effect.name
                const nameMatches = first.matched && (!grouped || name.toLowerCase().includes(query))
                return (
                  <div className={classes.statRow} key={key}>
                    <dt>
                      {nameMatches ? <mark>{name}</mark> : name}
                      {grouped && (
                        <span className={classes.statScope}>
                          {entries.map(({ effectKey, scope, matched }, index) => (
                            <span key={effectKey}>
                              {index > 0 && ', '}
                              {matched && !nameMatches ? <mark>{scope}</mark> : scope}
                            </span>
                          ))}
                        </span>
                      )}
                    </dt>
                    <dd>
                      {first.effect.modifier}
                      {first.note && <small data-upgrade={first.upgrade}>{first.note}</small>}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        )
      })}
    </fieldset>
  )
}
