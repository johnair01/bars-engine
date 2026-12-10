import { describe, expect, it } from 'vitest'
import { parseRecipeBar, recipeBarId } from '../recipe-bar'
import { cleanSave } from '../save'
import { tally } from '@/lib/patreon-goals/tally'

const LINE = 'Recipe BAR: Moon soup | stirred: a pinch | move: Open Up | opened the lid | small | door s | goal: Deliver the Books'

describe('first-hearth recipe BAR claim', () => {
  it('keeps rbar in the save', () => {
    expect(cleanSave({ name: 'Ana', rbar: LINE })!.rbar).toBe(LINE)
    expect(cleanSave({ name: 'Ana' })).not.toHaveProperty('rbar')
  })
  it('parses title and goal, and refuses lines without a goal', () => {
    expect(parseRecipeBar(LINE)).toMatchObject({ title: 'Moon soup', goalKey: 'books', goalTitle: 'Deliver the Books' })
    expect(parseRecipeBar('Recipe BAR: Moon soup | stirred: x')).toBeNull()
    expect(parseRecipeBar('hello')).toBeNull()
  })
  it('makes a stable id per code', () => {
    expect(recipeBarId('k3m9x2p7qa4c')).toBe(recipeBarId('k3m9x2p7qa4c'))
    expect(recipeBarId('k3m9x2p7qa4c')).not.toBe(recipeBarId('k3m9x2p7qa4d'))
  })
  it('the claimed row counts toward the goal tally', () => {
    const b = parseRecipeBar(LINE)!
    const t = tally([{ campaignGoal: b.goalTitle, status: 'active', archivedAt: null }])
    expect(t.find(g => g.key === 'books')!.planted).toBe(1)
  })
})
