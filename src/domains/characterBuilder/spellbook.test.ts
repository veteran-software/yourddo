import { expect, it } from 'vitest'
import { spellCapacity } from './spellbook'
import type { Book, Class } from './catalog'
import { newBuild, parseBuild } from './model'

const cls: Class = {
  id: 1,
  name: 'Cleric',
  kind: 'standard',
  description: '',
  spellcasting: { spellbookFile: 'spellbook/cleric.json', castingAbility: 'Wisdom', dcAbility: 'Wisdom' }
}
const s = { classes: new Map([[1, 1]]), trainingClass: 1, learned: [], learnedAtLevelStart: 0 }
const book: Book = { classId: 1, spellsByLevel: {} }

it('never opens a preparation tier from cantrips, missing rows, zero or negative counts', () => {
  for (const slotsByClassLevel of [undefined, [], [[4]], [[4, 0]], [[4, -1]]]) {
    expect(spellCapacity(s, cls, { ...book, slotsByClassLevel }, 1)).toMatchObject({ unlocked: false, remaining: 0 })
  }
  const slotsByClassLevel = [[4, 2]]
  expect(spellCapacity(s, cls, { ...book, slotsByClassLevel }, 1)).toMatchObject({ unlocked: true, remaining: 2 })
  const unknown = { ...cls, spellcasting: undefined }
  expect(spellCapacity(s, unknown, { ...book, slotsByClassLevel }, 1).unlocked).toBe(false)
})

it('does not turn an absent previous known row into a cumulative award', () => {
  const later = { ...s, classes: new Map([[1, 2]]) }
  for (const knownSpellsByClassLevel of [
    [],
    [[4], [4, 3]],
    [
      [4, 2],
      [4, 0]
    ],
    [
      [4, 2],
      [4, -1]
    ]
  ]) {
    expect(
      spellCapacity(
        later,
        cls,
        {
          ...book,
          slotsByClassLevel: [
            [4, 3],
            [4, 4]
          ],
          knownSpellsByClassLevel
        },
        1
      ).remaining
    ).toBe(0)
  }
})

it('rejects malformed spell actions and class references on import', () => {
  for (const fields of [{ action: 'grant' }, { classId: '1' }]) {
    const build = newBuild()
    Object.assign(build.levels[0].decisions, [{ kind: 'spell', spellId: 1, castingId: 2, ...fields }])
    expect(() => parseBuild(JSON.stringify(build))).toThrow()
  }
})
