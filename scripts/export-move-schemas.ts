/**
 * Export the move-record shapes (src/lib/board/move-rules.ts) as JSON Schema into schemas/moves/, so Python tools build
 * their Pydantic models from the same shapes the board checks (NPG-15). A test fails when a committed file differs from a
 * fresh export.
 *
 *   npx tsx scripts/export-move-schemas.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { FrameSchema, MoveRecordSchema, NextMoveSchema, RollSchema, UnpackingSchema, MOVE_RULES_VERSION } from '../src/lib/board/move-rules'
import { MOVE_OUTPUTS, MOVE_OUTPUTS_VERSION } from '../src/lib/allyship-deck/move-outputs'

const withId = (id: string, schema: z.ZodType) => () => ({
  $id: `https://bars-engine.vercel.app/schemas/moves/${id}`,
  'x-rules-version': MOVE_RULES_VERSION,
  ...(z.toJSONSchema(schema) as Record<string, unknown>),
})

export const MOVE_SCHEMAS: Record<string, () => Record<string, unknown>> = {
  'move-record.schema.json': withId('move-record.schema.json', MoveRecordSchema),
  'unpacking.schema.json': withId('unpacking.schema.json', UnpackingSchema),
  'roll.schema.json': withId('roll.schema.json', RollSchema),
  'next-move.schema.json': withId('next-move.schema.json', NextMoveSchema),
  'frame.schema.json': withId('frame.schema.json', FrameSchema),
  // Data, not a schema: what each move makes, for Python tools and tests.
  'move-outputs.json': () => ({ version: MOVE_OUTPUTS_VERSION, outputs: MOVE_OUTPUTS }),
}

if (process.argv[1] && process.argv[1].endsWith('export-move-schemas.ts')) {
  const dir = path.join(process.cwd(), 'schemas', 'moves')
  mkdirSync(dir, { recursive: true })
  for (const [file, schema] of Object.entries(MOVE_SCHEMAS)) {
    writeFileSync(path.join(dir, file), JSON.stringify(schema(), null, 2) + '\n')
    console.log(`wrote schemas/moves/${file}`)
  }
}
