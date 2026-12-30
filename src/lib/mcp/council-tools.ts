import { TOOLS as BASE_TOOLS } from './council-tools-base'
import { PLAY_TOOL_NAMES, PLAY_TOOLS } from './private-play-tools'
import { appTool } from './apps'
import { BOARD_APP_URI } from './board-app'
import { PLAY_CARD_URI } from '@/lib/cultivation/chat/card'

export {
  MAX_DOCS,
  MAX_IDS,
  MAX_LIVE_FILES,
  MAX_ROWS,
  ROW_DATA,
  STRAND,
} from './council-tools-base'
export { PLAY_TOOL_NAMES, PLAY_TOOLS } from './private-play-tools'

/** Council tools that draw the shared board view (ui://council-board/board-view.html). */
const BOARD_VIEW_TOOLS = new Set(['read_rows', 'read_answers', 'list_open', 'close_read', 'close_say'])

type ToolWithMeta = { name: string; _meta?: Record<string, unknown> }

/** Council MCP tool registry: base tools plus the one canonical set of private BAR play tools, with their MCP App view. */
export const TOOLS = [
  ...BASE_TOOLS
    .filter((tool) => !PLAY_TOOL_NAMES.has(tool.name))
    .map((tool) => {
      if (!BOARD_VIEW_TOOLS.has(tool.name)) return tool
      const meta = (tool as ToolWithMeta)._meta
      return appTool({ ...tool, _meta: { ...meta, ui: { resourceUri: BOARD_APP_URI } } })
    }),
  ...PLAY_TOOLS.map((tool) => appTool({
    ...tool,
    _meta: {
      ui: tool.name === 'play_watch'
        ? { resourceUri: PLAY_CARD_URI, visibility: ['model', 'app'] }
        : { resourceUri: PLAY_CARD_URI },
    },
  })),
]
