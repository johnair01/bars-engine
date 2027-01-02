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
    description: 'Called by the in-game F1 feedback window. Stores the screenshot and opens one ready ticket with the '
      + 'note, marks and last 20 seconds of input in its basis. Idempotent; needs no ruling or goal.',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        surface: { type: 'string' },
        pageUrl: { type: 'string' },
        pageTitle: { type: 'string' },
        viewport: {
          type: 'object',
          properties: { w: { type: 'number' }, h: { type: 'number' } },
        },
        marks: {
          type: 'array',
          maxItems: 50,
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
          items: {
            type: 'object',
            properties: {
              t: { type: 'number' },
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
        at: { type: 'string' },
        lanes: { type: 'array', items: { type: 'string' }, description: 'Lanes in order; default claude.' },
        by: { type: 'string' },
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
