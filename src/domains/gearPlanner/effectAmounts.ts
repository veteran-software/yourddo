const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 })

// Remove binary arithmetic noise at integer boundaries before truncating for display.
const wholePercent = (points: number) => Math.trunc(Number(points.toFixed(10)))

export function displayedAmount(amount: number, unit = '', rounding?: 'round' | 'trunc') {
  if (rounding === 'round') return Math.sign(amount) * Math.round(Number(Math.abs(amount).toFixed(10)))
  if (unit === '%' || rounding === 'trunc') return wholePercent(amount)
  return amount
}

// Discrepancy data is already in display units, including percentage points.
export function discrepancyValue(
  value: unknown,
  { stat, statDisplayName, unit }: { stat?: unknown; statDisplayName?: unknown; unit?: unknown }
) {
  if (typeof value !== 'number') return String(value)
  if (
    stat === 'BaseWeaponDamageDiceModifier' ||
    statDisplayName === 'Weapon Damage Dice' ||
    stat === 'Weapon Damage Dice' ||
    unit === '[W]'
  )
    return String(value)
  const rounding = unit === 'coefficient' || unit === 'multiplier' ? 'round' : 'trunc'
  return String(displayedAmount(value, '', rounding))
}

interface Amount {
  amount?: number
  unit?: string
  rounding?: 'round' | 'trunc'
}

export function displayedGain(before: Amount | undefined, after: Amount | undefined) {
  return displayedAmount(after?.amount ?? 0, after?.unit, after?.rounding) -
    displayedAmount(before?.amount ?? 0, before?.unit, before?.rounding)
}

export function formatAmount(amount: number, unit = '', signed = false, rounding?: 'round' | 'trunc') {
  const value = displayedAmount(amount, unit, rounding)
  return (signed && value > 0 ? '+' : '') + number.format(value || 0) + unit
}

export function percentModifier(points: number, signed = false) {
  const whole = wholePercent(points)
  return {
    modifier: (signed && whole > 0 ? '+' : '') + String(whole) + '%',
    ...(whole !== points && { calculationValue: points })
  }
}

export function displayPercentModifier(modifier: string | undefined) {
  if (!modifier || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)%$/.test(modifier)) return { modifier }
  return percentModifier(Number(modifier.slice(0, -1)), modifier.startsWith('+'))
}
