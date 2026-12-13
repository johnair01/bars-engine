import catalog from './character-body-catalog.json'

export const characterBodies = catalog
export const appearanceControls = ['width', 'depth', 'chest', 'waist', 'hips', 'shoulders', 'height', 'legs', 'arms', 'trunk'] as const
type Control = typeof appearanceControls[number]
const schema = 'calrunia.morphology.recipe.v1'
const invariants = ['head-proportions-during-stature', 'stature-horizontal-scale-neutral']

export type AppearanceRecipe = {
  schema: typeof schema
  identity: string
  source: { file: string; sha256: string }
  controls: Record<Control, number>
  invariants: string[]
  compiler: '004B3'
  qualification: 'runtime-recipe-candidate'
}

export function createAppearance(body: typeof characterBodies[number], identity = ''): AppearanceRecipe {
  return {
    schema, identity: identity.slice(0, 80), source: { file: body.file, sha256: body.sha256 },
    controls: Object.fromEntries(appearanceControls.map(key => [key, 0])) as AppearanceRecipe['controls'],
    invariants: [...invariants], compiler: '004B3', qualification: 'runtime-recipe-candidate',
  }
}

export function appearanceBody(recipe: Pick<AppearanceRecipe, 'source'>) {
  return characterBodies.find(body => body.file === recipe.source.file && body.sha256 === recipe.source.sha256)
}

export function parseAppearance(raw: unknown): AppearanceRecipe | null {
  const record = (value: unknown): Record<string, unknown> | null =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  const recipe = record(raw)
  if (!recipe || recipe.schema !== schema || recipe.compiler !== '004B3' ||
      typeof recipe.identity !== 'string' || recipe.identity.length > 80) return null
  const source = record(recipe.source)
  const body = characterBodies.find(entry => source?.file === entry.file && source.sha256 === entry.sha256)
  const controls = record(recipe.controls)
  if (!body || !controls || Object.keys(controls).length !== appearanceControls.length) return null
  const next = createAppearance(body, recipe.identity.trim())
  for (const key of appearanceControls) {
    const value = controls[key]
    if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > 100) return null
    next.controls[key] = value
  }
  return next
}
