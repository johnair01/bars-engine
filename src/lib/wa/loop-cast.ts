/**
 * Who speaks at each stop of the first-hour loop, cast from the sect's NPC list (public/wa/woka/catalog-sect.json:
 * the six Elders, Master Yun and the eighteen named disciples). Wendell, 2026-12-11: "These characters should be
 * imported from the NPC list and have access to creating and growing up bars in the interface". No stop gets a new
 * character: every name here is a catalog entry, and a test checks each id and name against the catalog.
 *
 * Which disciple keeps the garden and which keeps the board is a default this session took (Olviath Gaelith, a
 * devoted guardian, tends; Gavarend Gaelith, a joyful connector, hands out quests), posted to the Council Board.
 */
export type LoopStop = 'yun' | 'elder' | 'garden' | 'board'

export interface CastNpc {
  /** The catalog texture id, e.g. wa:sect:d04. */
  id: string
  /** The name as the catalog gives it. */
  name: string
  /** What the player calls them in a line, when it differs from the catalog name (the Elder goes by her face). */
  called: string
  /** One plain clause on what this character does in the loop. */
  role: string
}

export const LOOP_CAST: Record<LoopStop, CastNpc> = {
  yun: { id: 'wa:sect:yun', name: 'Master Yun', called: 'Master Yun', role: 'welcomes you and helps you name your first BAR' },
  elder: {
    id: 'wa:sect:shaman',
    name: 'North-west Elder',
    called: 'the Shaman Elder',
    role: 'offers the first sect quest and keeps what you report as a BAR',
  },
  garden: { id: 'wa:sect:d04', name: 'Olviath Gaelith', called: 'Olviath Gaelith', role: 'keeps the garden where BARs are planted and grown' },
  board: { id: 'wa:sect:d14', name: 'Gavarend Gaelith', called: 'Gavarend Gaelith', role: 'keeps the community Mission Board and gives today’s quest for a BAR you hold' },
}

export function isLoopStop(v: string | null | undefined): v is LoopStop {
  return v === 'yun' || v === 'elder' || v === 'garden' || v === 'board'
}
