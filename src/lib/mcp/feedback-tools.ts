/**
 * The MCP's in-game feedback entry point: one tool, post_feedback. The F1 note window (public/feedback/
 * council-feedback.js) calls it, and the board-session bridge (POST /api/feedback/note) runs the same
 * postFeedback call when the page holds the board owner's sign-in cookie.
 */
import { postFeedback } from '@/lib/feedback/note'
import type { Author } from '@/lib/board/author'
import { TOOLS } from '@/lib/mcp/council-tools'

export const FEEDBACK_TOOLS = [
  {
    name: 'post_feedback',
    title: 'File an in-game feedback note',
    description: 'File one note from the in-game F1 feedback window on a game surface. Stores the screenshot through '
      + 'the same picture store as put_picture (round feedback-<surface>) and opens one ready WorkTicket carrying the '
      + 'note, the surface and page URL, each numbered mark with its coordinates (x, y, w, h as 0..1 fractions of the '
      + 'viewport; an area box or a tagged object), the last 20 seconds of play input (wheel, pointer and game keys; '
      + 'nothing typed in the note box) and the screenshot reference. A lane claims it with work_begin and reads the '
      + 'full record in the ticket\'s basis (basis.marks, basis.inputTrail, basis.screenshot). Idempotent: the same '
      + 'note sent twice makes one ticket. Needs no ruling, source or LensGoal; lanes default to claude.',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: 'The note text. He may refer to marks by their numbers ("1", "2").' },
        surface: { type: 'string', description: 'The game surface, e.g. `commons-graph`; taken from pageUrl when left out.' },
        pageUrl: { type: 'string', description: 'The page the note was written on.' },
        pageTitle: { type: 'string', description: 'The page title.' },
        viewport: {
          type: 'object',
          description: 'The viewport the marks are measured against.',
          properties: { w: { type: 'number' }, h: { type: 'number' } },
        },
        marks: {
          type: 'array',
          maxItems: 50,
          description: 'Numbered marks, in the order drawn. n is set by the server from the list order.',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['area', 'object'] },
              x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
              label: { type: 'string' },
              target: {
                type: 'object',
                properties: {
                  tag: { type: 'string' }, id: { type: 'string' }, selector: { type: 'string' }, text: { type: 'string' },
                },
              },
            },
          },
        },
        inputTrail: {
          type: 'array',
          maxItems: 300,
          description: 'The last 20 seconds of play input. Nothing typed in the note box is in it.',
          items: {
            type: 'object',
            properties: {
              t: { type: 'number', description: 'Epoch milliseconds.' },
              type: { type: 'string', enum: ['move', 'down', 'up', 'wheel', 'key'] },
              x: { type: 'number' }, y: { type: 'number' },
              key: { type: 'string' }, button: { type: 'number' },
              dx: { type: 'number' }, dy: { type: 'number' },
            },
          },
        },
        screenshot: {
          type: 'object',
          description: 'The captured frame: data is a data:image/png, jpeg, webp or gif URI under 3 MB decoded.',
          properties: { data: { type: 'string' }, type: { type: 'string' } },
        },
        at: { type: 'string', description: 'When the note was sent, ISO 8601. Defaults to now.' },
        lanes: { type: 'array', items: { type: 'string' }, description: 'Lanes in order; default claude.' },
        by: { type: 'string', description: 'A short name for the page or session that sent it.' },
      },
      required: ['note', 'surface', 'pageUrl'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
]

// Registered when this module loads (route.ts imports it for postFeedbackTool), the way route-core adds the
// claude-team tools, so the shared tool list in council-tools.ts needs no edit of its own.
TOOLS.push(...(FEEDBACK_TOOLS as unknown as (typeof TOOLS)[number][]))

export async function postFeedbackTool(
  args: Record<string, unknown>,
  who: Author,
  helper?: string,
): Promise<{ content: { type: 'text'; text: string }[]; isError: boolean }> {
  try {
    const r = await postFeedback(args, who, undefined, helper)
    return r.ok
      ? { content: [{ type: 'text', text: JSON.stringify(r, null, 2) }], isError: false }
      : { content: [{ type: 'text', text: r.error }], isError: true }
  } catch (e) {
    return { content: [{ type: 'text', text: `post_feedback failed: ${e instanceof Error ? e.message : String(e)}` }], isError: true }
  }
}
