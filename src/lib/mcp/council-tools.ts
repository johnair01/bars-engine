import { TOOLS as BASE_TOOLS } from './council-tools-base'
import { PLAY_TOOL_NAMES, PLAY_TOOLS } from './private-play-tools'

export {
  MAX_DOCS,
  MAX_IDS,
  MAX_LIVE_FILES,
  MAX_ROWS,
  ROW_DATA,
  STRAND,
} from './council-tools-base'
export { PLAY_TOOL_NAMES, PLAY_TOOLS } from './private-play-tools'

/** Council MCP tool registry: base tools plus the one canonical set of private BAR play tools. */
export const TOOLS = [
  ...BASE_TOOLS.filter((tool) => !PLAY_TOOL_NAMES.has(tool.name)),
  ...PLAY_TOOLS,
]
