/**
 * The MCP App Views the Council Board MCP server publishes, registered through the ext-apps server helpers.
 * The route imports this module so resources/list and resources/read have every entry before the first request.
 */
import { PLAY_RESOURCE } from '@/lib/cultivation/chat/card'
import { readPlayResource } from '@/lib/cultivation/chat/card-html'
import { LOOK_RESOURCE, readLookResource } from '@/lib/board/look-app/look'
import { BOARD_APP_RESOURCE } from './board-app'
import { readBoardResource } from './board-app-html'
import { appResource } from './apps'

export const LOOK_APP_RESOURCE = appResource(LOOK_RESOURCE, () => readLookResource(LOOK_RESOURCE.uri)!)
export const PLAY_APP_RESOURCE = appResource(PLAY_RESOURCE, () => readPlayResource(PLAY_RESOURCE.uri)!)
export const BOARD_APP_RESOURCE_ENTRY = appResource(BOARD_APP_RESOURCE, () => readBoardResource(BOARD_APP_RESOURCE.uri)!)
