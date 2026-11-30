/**
 * The one meeting room. Wendell, 2026-11-30: one room for now, bookable, on and off at will by the admin from inside
 * the game. While it is on, the room's regular features (its NPCs and quests) are paused and its Jitsi room is open;
 * while it is off, the room is an ordinary room.
 */
import { tagsForPlayer, type WaPlayerRow } from './player'
import { WA_EDITOR_PLAYER_IDS } from './config'

/** Room keys the switch knows. Any other key is refused, so a stray POST cannot make rows. */
export const MEETING_ROOMS: Record<string, { label: string; jitsiRoom: string }> = {
  'founders-hall': { label: "Founder's Hall", jitsiRoom: 'heaven-sect-court-founders-hall' },
}

export type MeetingRow = { on: boolean; title: string | null; until: Date | null } | null

export type MeetingState = { room: string; on: boolean; title: string | null; until: string | null; jitsiRoom: string }

/** A row that is on but past its `until` counts as off, so a forgotten booking ends by itself. */
export function meetingState(room: string, row: MeetingRow, now = new Date()): MeetingState {
  const known = MEETING_ROOMS[room]
  const expired = Boolean(row?.until && row.until.getTime() <= now.getTime())
  const on = Boolean(row?.on) && !expired
  return {
    room,
    on,
    title: on ? row?.title ?? null : null,
    until: on && row?.until ? row.until.toISOString() : null,
    jitsiRoom: known?.jitsiRoom ?? room,
  }
}

/** Only an admin switches a meeting room: the admin role, or a player id on the explicit allow-list. */
export function canToggleMeeting(player: WaPlayerRow): boolean {
  return WA_EDITOR_PLAYER_IDS.includes(player.id) || tagsForPlayer(player).includes('admin')
}

export function parseToggle(body: unknown): { ok: true; on: boolean; title: string | null; minutes: number | null } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  if (typeof b.on !== 'boolean') return { ok: false, error: '`on` must be true or false' }
  const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 80) : null
  let minutes: number | null = null
  if (b.minutes !== undefined && b.minutes !== null) {
    if (typeof b.minutes !== 'number' || !Number.isFinite(b.minutes) || b.minutes <= 0 || b.minutes > 24 * 60) {
      return { ok: false, error: '`minutes` must be between 1 and 1440' }
    }
    minutes = Math.round(b.minutes)
  }
  return { ok: true, on: b.on, title, minutes }
}
