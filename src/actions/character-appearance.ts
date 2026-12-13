'use server'

import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { parseAppearance, appearanceBody, createAppearance, characterBodies } from '@/lib/character-appearance'
import { cleanSave, GUEST_ID_RE } from '@/lib/patreon-demo/save'

export async function savePlayerAppearance(raw: unknown) {
  const player = await getCurrentPlayer()
  if (!player) return { error: 'Sign in to save this appearance.' }
  const recipe = parseAppearance(raw)
  if (!recipe) return { error: 'This appearance recipe is invalid.' }
  await db.player.update({ where: { id: player.id }, data: { appearance3d: recipe } })
  return { recipe }
}

export async function loadGuestAppearance(code: string) {
  if (typeof code !== 'string' || !GUEST_ID_RE.test(code)) return { error: 'Enter your Patreon return code.' }
  const row = await db.patreonDemoSave.findUnique({ where: { guestId: code }, select: { data: true, appearance3d: true } })
  if (!row) return { error: 'There is no Patreon save for that code.' }
  const progress = cleanSave(row.data)
  const body = characterBodies.find(entry => entry.key === progress?.body) ?? characterBodies[0]
  return { recipe: parseAppearance(row.appearance3d) ?? createAppearance(body, progress?.name) }
}

export async function saveGuestAppearance(code: string, raw: unknown) {
  if (typeof code !== 'string' || !GUEST_ID_RE.test(code)) return { error: 'Enter your Patreon return code.' }
  const recipe = parseAppearance(raw)
  if (!recipe) return { error: 'This appearance recipe is invalid.' }
  const body = appearanceBody(recipe)!
  recipe.identity = recipe.identity.slice(0, 60)
  // Keep the legacy guest snapshot's name/body in step while updating only the appearance fields.
  const updated = await db.$executeRaw`
    UPDATE "patreon_demo_saves"
    SET "appearance_3d" = ${JSON.stringify(recipe)}::jsonb,
        "data" = "data" || jsonb_build_object('name', ${recipe.identity}::text, 'body', ${body.key}::text),
        "updated_at" = CURRENT_TIMESTAMP
    WHERE "guest_id" = ${code}
  `
  if (!updated) return { error: 'There is no Patreon save for that code.' }
  return { recipe }
}
