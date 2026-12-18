import { resolveCasting, type Book, type Casting, type Catalog, type Class } from './catalog'
import type { Decision } from './model'
import type { Sheet } from './sheet'

export type KnownSpell = Casting & {
  classId: number
  spellLevel: number
  prepared?: 'automatic' | 'manual'
}

// The export has no acquisition-mode field. Never infer a full list from a missing known table.
const fullLists = new Set(
  [
    'cleric',
    'dark-apostate',
    'druid',
    'blight-caster',
    'ranger',
    'dark-hunter',
    'paladin',
    'sacred-fist',
    'dragon-disciple'
  ].map((name) => 'spellbook/' + name + '.json')
)
const inscriptionFeats = new Set([1879063578, 1879132525, 1879255840])

export function spellModel(cls: Class, book: Book) {
  if (book.knownSpellsByClassLevel) return 'limited'
  if (cls.classLevels?.some((row) => row.grantedFeats?.some((f) => inscriptionFeats.has(f.id)))) return 'inscription'
  if (fullLists.has(cls.spellcasting?.spellbookFile ?? '')) return 'full'
  return 'unknown'
}

export function spellCapacity(
  s: Pick<Sheet, 'classes' | 'learned' | 'trainingClass' | 'learnedAtLevelStart'>,
  cls: Class,
  book: Book,
  tier: number
) {
  const row = (s.classes.get(cls.id) ?? 0) - 1
  const model = spellModel(cls, book)
  const slots = book.slotsByClassLevel?.[row]?.[tier] ?? -1
  const known = s.learned.filter((v) => v.classId === cls.id && v.spellLevel === tier)
  if (model === 'limited') {
    const limit = Math.max(0, book.knownSpellsByClassLevel?.[row]?.[tier] ?? 0)
    const previous = row === 0 ? 0 : book.knownSpellsByClassLevel?.[row - 1]?.[tier]
    const spent = s.learned
      .slice(s.learnedAtLevelStart)
      .filter((v) => v.classId === cls.id && v.spellLevel === tier).length
    // Bard can learn spells on rows with zero base cast slots.
    const award = previous === undefined ? 0 : limit - Math.max(0, previous)
    const unlocked = slots >= 0 && limit > 0
    const remaining =
      unlocked && s.trainingClass === cls.id ? Math.max(0, Math.min(limit - known.length, award - spent)) : 0
    return { model, known, unlocked, limit, used: known.length, remaining } as const
  }
  const used = known.filter((v) => v.prepared === 'manual').length
  return {
    model,
    known,
    unlocked: slots > 0 && model !== 'unknown',
    limit: slots,
    used,
    remaining: model === 'unknown' ? 0 : Math.max(0, slots - used)
  } as const
}

function knownSpell(ref: Casting, classId: number, spellLevel: number, automatic?: boolean): KnownSpell {
  const entry: KnownSpell = { spellId: ref.spellId, castingId: ref.castingId, classId, spellLevel }
  if (automatic) entry.prepared = 'automatic'
  return entry
}

export function grantClassList(s: Sheet, data: Catalog, cls: Class, book: Book, level: number) {
  if (spellModel(cls, book) !== 'full') return
  for (const [key, refs] of Object.entries(book.spellsByLevel)) {
    const tier = Number(key)
    if ((book.slotsByClassLevel?.[level - 1]?.[tier] ?? 0) <= 0) continue
    if ((book.slotsByClassLevel?.[level - 2]?.[tier] ?? 0) > 0) continue
    const seen = new Set(s.learned.filter((v) => v.classId === cls.id).map((v) => v.castingId))
    for (const ref of refs) {
      if (seen.has(ref.castingId)) continue
      const spell = resolveCasting(data, ref)
      if (spell?.spellLevel !== tier) continue
      seen.add(ref.castingId)
      s.learned.push(knownSpell(ref, cls.id, tier, spell.alwaysPrepared))
    }
  }
}

type SpellDecision = Extract<Decision, { kind: 'spell' }>

// Legacy full-list selections represent preparation requests. Retain all picks for correction.
export function spellAction(d: SpellDecision, model: ReturnType<typeof spellModel>) {
  return d.action ?? (model === 'full' ? 'prepare' : 'learn')
}

export function applySpell(s: Sheet, data: Catalog, d: SpellDecision, pending: (reason: string) => string | undefined) {
  const cls = data.classes.get(d.classId ?? s.trainingClass ?? -1)
  const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
  const spell = resolveCasting(data, d)
  const tier = spell?.spellLevel
  if (
    !cls ||
    !book ||
    tier === undefined ||
    !book.spellsByLevel[tier]?.some((r) => r.spellId === d.spellId && r.castingId === d.castingId)
  )
    return 'Casting is outside this class spellbook'
  const { model, known, remaining, unlocked } = spellCapacity(s, cls, book, tier)
  if (model === 'unknown') return 'Missing published spell acquisition rules for ' + cls.name
  const label = cls.name + ' ' + String(s.classes.get(cls.id) ?? 0)
  if (!unlocked) return 'Spell level ' + String(tier) + ' unavailable at ' + label
  const entry = known.find((v) => v.castingId === d.castingId)
  const action = spellAction(d, model)
  if (action === 'prepare' || action === 'unprepare') return changePreparation(entry, action, model, remaining, label)
  if (entry) return 'Casting already learned'
  if (s.granted.has(d.castingId)) return 'Casting already granted'
  const problem = acquisitionProblem(action, model, s.trainingClass === cls.id, remaining, label, pending)
  if (problem) return problem
  s.learned.push(knownSpell(d, cls.id, tier, spell?.alwaysPrepared))
}

function acquisitionProblem(
  action: 'learn' | 'inscribe',
  model: ReturnType<typeof spellModel>,
  training: boolean,
  remaining: number,
  label: string,
  pending: (reason: string) => string | undefined
) {
  if (action === 'inscribe') return model === 'inscription' ? undefined : 'Inscription unavailable for this class'
  if (!training) return 'Learn spells on a level of this class'
  if (model !== 'limited') return pending('Missing published learned spells award for this level')
  if (!remaining) return 'No more choices for this spell level at ' + label
}

function changePreparation(
  entry: KnownSpell | undefined,
  action: 'prepare' | 'unprepare',
  model: ReturnType<typeof spellModel>,
  remaining: number,
  label: string
) {
  if (model === 'limited') return 'Known spells are already available'
  if (!entry) return 'Learn or inscribe this spell first'
  if (entry.prepared === 'automatic') return 'Already automatically prepared. Remove the redundant selection.'
  if (action === 'unprepare') {
    if (!entry.prepared) return 'Spell is not prepared'
    delete entry.prepared
    return
  }
  if (entry.prepared) return 'Spell already prepared'
  if (!remaining) return 'No preparation slots left for this spell level at ' + label
  entry.prepared = 'manual'
}
