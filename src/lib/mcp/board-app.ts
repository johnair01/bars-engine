/**
 * The Council Board screens as one MCP App view (ui://council-board/board-view.html).
 *
 * The board's read tools and its evening close answer text for every client. When the client draws MCP Apps, the same
 * tools also carry the screen's structuredContent and this view's uri, so the host can draw it beside the chat:
 *   list_open      -> screen "open": what waits on him and on a lane
 *   read_rows      -> screen "rows": the rows the ids name
 *   read_answers   -> screen "answers": what he said to each row, and when
 *   decision_queue -> screen "decisions": the top open decisions and their links
 *   close_read / close_say -> screen "close": the evening close, and a box that sends close_say
 *
 * Every screen is built from the tool's own answer, so the view never holds state the server cannot repeat. The builders
 * are pure, for the tests; board-app-html.ts draws them.
 */
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { BOARD_ORIGIN } from '@/lib/board/look-app/view'

export const BOARD_APP_URI = 'ui://council-board/board-view.html'

/** The view's page and what the host sandbox lets it load: the board's origin and its three fonts. */
export const BOARD_APP_META = {
  ui: {
    csp: {
      resourceDomains: [BOARD_ORIGIN, 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
      connectDomains: [],
    },
    prefersBorder: false,
  },
}

export const BOARD_APP_RESOURCE = {
  uri: BOARD_APP_URI,
  name: 'board-view',
  title: 'Council Board view',
  description: 'The Council Board screens in chat: what is open, rows, his answers, the top decisions, and the evening close.',
  mimeType: RESOURCE_MIME_TYPE,
  _meta: BOARD_APP_META,
}

export const BOARD_SCREENS = ['open', 'rows', 'answers', 'decisions', 'close'] as const
export type BoardScreen = (typeof BOARD_SCREENS)[number]

type Json = Record<string, unknown>
export type ScreenResult = {
  content: Array<{ type?: string; text?: string }>
  isError: boolean
  structuredContent?: Json
  _meta?: Json
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const list = (v: unknown) => (Array.isArray(v) ? v : [])

/** The screen's data from one tool's JSON answer. Pure, so a test can read it without a database. */
export function boardScreen(kind: BoardScreen, data: Json): Json {
  if (kind === 'open') {
    return {
      screen: 'open',
      asOf: str(data.asOf),
      totalQuestions: typeof data.totalQuestions === 'number' ? data.totalQuestions : list(data.questions).length,
      questions: list(data.questions),
      battleTurns: list(data.battleTurns),
      readyTickets: data.readyTickets && typeof data.readyTickets === 'object' ? data.readyTickets : {},
      ...(list(data.failed).length ? { failed: list(data.failed) } : {}),
    }
  }
  if (kind === 'rows') {
    const docs = data.docs && typeof data.docs === 'object' ? (data.docs as Json) : {}
    const postedVia = data.postedVia && typeof data.postedVia === 'object' ? (data.postedVia as Json) : {}
    const savedAt = data.savedAt && typeof data.savedAt === 'object' ? (data.savedAt as Json) : {}
    const rows = Object.keys(docs).map((id) => ({
      id,
      data: docs[id] && typeof docs[id] === 'object' ? docs[id] : null,
      postedVia: str(postedVia[id]) || null,
      savedAt: str(savedAt[id]) || null,
    }))
    return {
      screen: 'rows',
      collection: str(data.collection) || 'rows',
      rows,
      ...(data.didYouMean && typeof data.didYouMean === 'object' ? { didYouMean: data.didYouMean } : {}),
    }
  }
  if (kind === 'answers') return { screen: 'answers', answers: list(data.answers) }
  if (kind === 'decisions') return { screen: 'decisions', decisions: list(data.decisions) }
  return {
    screen: 'close',
    date: str(data.date),
    status: str(data.status),
    move: str(data.move),
    text: str(data.text),
    ...(typeof data.error === 'string' && data.error ? { error: data.error } : {}),
    ...(typeof data.ticketId === 'string' && data.ticketId ? { ticketId: data.ticketId } : {}),
  }
}

/**
 * One tool's result with its board screen attached: the exact text stays first, the structured screen rides beside it,
 * and `_meta.ui.resourceUri` names the view the host draws. A refused result (isError) is left untouched.
 */
export function withBoardScreen<T extends ScreenResult>(kind: BoardScreen, result: T): T & ScreenResult {
  if (result.isError) return result
  let data: Json
  try {
    const first = result.content && result.content[0] && typeof result.content[0].text === 'string' ? result.content[0].text : ''
    const parsed = JSON.parse(first) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return result
    data = parsed as Json
  } catch { return result }
  return {
    ...result,
    structuredContent: boardScreen(kind, data),
    _meta: { ...(result._meta ?? {}), ui: { ...((result._meta?.ui as Json) ?? {}), resourceUri: BOARD_APP_URI } },
  } as T & ScreenResult
}
