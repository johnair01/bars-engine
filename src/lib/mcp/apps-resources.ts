/**
 * The two MCP App Views the Council Board MCP server publishes, registered through the ext-apps server helpers.
 * The route imports this module so resources/list and resources/read have both entries before the first request.
 */
import { PLAY_RESOURCE } from '@/lib/cultivation/chat/card'
import { readPlayResource } from '@/lib/cultivation/chat/card-html'
import { LOOK_RESOURCE, readLookResource } from '@/lib/board/look-app/look'
import { appResource } from './apps'

export const LOOK_APP_RESOURCE = appResource(LOOK_RESOURCE, () => readLookResource(LOOK_RESOURCE.uri)!)
export const PLAY_APP_RESOURCE = appResource(PLAY_RESOURCE, () => readPlayResource(PLAY_RESOURCE.uri)!)
