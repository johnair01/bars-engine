import { NextRequest, NextResponse } from 'next/server'
import { POST as postHandler, GET as getHandler, DELETE as deleteHandler, OPTIONS as optionsHandler } from '@/lib/mcp/council-route-api'
import { handlePrivatePlay } from '@/lib/mcp/private-play-gateway'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * @route POST /api/mcp
 * @entity SYSTEM
 * @description The Council Board's MCP server, Streamable HTTP with JSON answers: post_rows, read_rows, put_picture,
 *   find_records, read_picture, list_pictures, post_board_docs, read_answers, list_open, check_visible, list_tickets, post_ticket, steer_ticket, amend_ticket, close_ticket, put_content,
 *   close_read, close_say, play_read, play_say, play_record_reading (the private native BAR core loop played in chat), farm_world_change, farm_world_read, whoami, the look card (show_look, answer_look, ask_look; resources/read draws it), the live game files (put_live_files, read_live_file,
 *   list_live_files, revert_live_file, remove_live_file), and the pipeline door's nine (pipeline_status, pipeline_next, loop_checks,
 *   asset_brief, asset_verify, canon_lookup, ontology_profile, mechanic_eval, faces_lens), shaman_intake, and the
 *   library's quests and books, read only (list_books, book_quests, book_manifest, book_read), and the character manufacturing's three (list_sprite_parts,
 *   read_sprite_part, compose_sprite)
 * @permissions COUNCIL_MENU_TOKEN, as Authorization: Bearer <key>, a bare header or ?token=
 * @energyCost 0 (the board's store, no model call)
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store), BAR (a row is a unit of the council's record)
 * @example POST /api/mcp {"jsonrpc":"2.0","id":1,"method":"tools/list"}
 * @agentDiscoverable false
 */
export async function POST(req: NextRequest) {
  // Unit tests pass a minimal request mock with json(); the private play gateway only runs for real NextRequests.
  if (typeof req.text !== 'function') return postHandler(req)
  const raw = await req.text()
  let body: Parameters<typeof handlePrivatePlay>[2] = null
  try { body = JSON.parse(raw) } catch { body = null }
  const intercepted = await handlePrivatePlay(req, raw, body)
  if (intercepted) return intercepted
  return postHandler(new NextRequest(req.url, { method: 'POST', headers: req.headers, body: raw }))
}

/**
 * @route GET /api/mcp
 * @entity SYSTEM
 * @description The MCP transport's GET, answered 405: this server answers a POST with JSON and opens no SSE stream
 * @permissions COUNCIL_MENU_TOKEN
 * @energyCost 0
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store)
 * @example GET /api/mcp
 * @agentDiscoverable false
 */
export function GET() {
  return getHandler()
}

/**
 * @route DELETE /api/mcp
 * @entity SYSTEM
 * @description Answered 405: the server keeps no session to end (MCP 2026-07-28 removed sessions)
 * @permissions COUNCIL_MENU_TOKEN
 * @energyCost 0
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store)
 * @example DELETE /api/mcp
 * @agentDiscoverable false
 */
export function DELETE() {
  return deleteHandler()
}

/**
 * OPTIONS for a browser: the in-game feedback note window (public/feedback/council-feedback.js) runs on /live pages,
 * which are served with `sandbox allow-scripts` (an opaque origin), so its tools/call is a cross-origin POST.
 */
export function OPTIONS() {
  return optionsHandler()
}
