import { z } from 'zod'
/** Existing BAR capture, with one fixed, provenance-pinned botanical receiver.
 * The browser supplies authored text and the saved reflection UUID only. */
export const KEEPSAKE_SOURCE = 'commons_garden_of_ideas_008'
export const KEEPSAKE_ARTIFACT = { assetRef: 'uaf:obj-commons-garden-of-ideas@32170889b8cd0a2b03eded6a473265de71b51560e0cd49ab5d096a1fed6d4315', recipe: 'heaven-sect', stage: 'mature', recipeRevision: '31cfda2ebd77c0717852c61d1c2c4a42cd2e4127cbc83f1f84a7bbb613e1fe2b', rendererRevision: '6859c20e8d1c54c4137527e816098fe72e224dd65182dbd1f46976df81d854b4', exhibitRevision: 'ebe338d866c0fd95116b6d1cb14a91b1f178ddbe178252fdbd6d20b0352b8d67' } as const
export const keepsakeInput = z.object({
  reflectionId: z.string().uuid(),
  title: z.string().trim().min(3).max(140),
  reflection: z.string().trim().min(1).max(4000),
}).strict()
export type KeepsakeInput = z.infer<typeof keepsakeInput>
export type NativeKeepsake = KeepsakeInput & { barId: string; artifact: typeof KEEPSAKE_ARTIFACT }
