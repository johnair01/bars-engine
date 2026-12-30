/**
 * MCP Apps (SEP-1865) server helpers for the Council Board MCP server.
 *
 * The board's JSON-RPC transport is hand-written (src/lib/mcp/council-route-api.ts), so this module adapts the
 * @modelcontextprotocol/ext-apps/server registration helpers to a table the route reads:
 *   - appTool(...) runs registerAppTool, which normalises `_meta.ui.resourceUri` (and keeps the deprecated flat
 *     `ui/resourceUri` key for older hosts), and returns the tool definition tools/list publishes;
 *   - appResource(...) runs registerAppResource, which defaults the MIME type to `text/html;profile=mcp-app`, and
 *     records the resource descriptor and its read callback for resources/list and resources/read.
 * The MIME type and extension id come from the pinned package, so the server advertises the same values the spec names.
 */
import {
  EXTENSION_ID, RESOURCE_MIME_TYPE, getUiCapability, registerAppResource, registerAppTool,
} from '@modelcontextprotocol/ext-apps/server'
import type { McpServer } from '@modelcontextprotocol/server'

export const UI_EXTENSION_ID = EXTENSION_ID
export const APP_MIME_TYPE = RESOURCE_MIME_TYPE

export type AppTool = { name: string; description?: string; [key: string]: unknown }
export type AppResource = {
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  _meta?: Record<string, unknown>
  [key: string]: unknown
}
export type AppResourceContents = { contents: Array<Record<string, unknown>>; [key: string]: unknown }

/** Register one UI tool through the ext-apps server helper, returning the definition tools/list publishes. */
export function appTool<T extends AppTool>(tool: T): T {
  let registered: T | null = null
  const server = {
    registerTool: (name: string, config: Record<string, unknown>) => {
      registered = { name, ...config } as T
      return registered as never
    },
  } as unknown as Pick<McpServer, 'registerTool'>
  // The callback is not called here: the route dispatches every tool itself, and this table only keeps the metadata.
  registerAppTool(server as never, tool.name, tool as never, (() => ({ content: [] })) as never)
  return registered ?? tool
}

const RESOURCES: AppResource[] = []
const READERS = new Map<string, () => AppResourceContents>()

/** Register one ui:// resource through the ext-apps server helper, so resources/list and resources/read serve it. */
export function appResource<T extends AppResource>(resource: T, read: () => AppResourceContents): T & AppResource {
  let registered: (T & AppResource) | null = null
  const server = {
    registerResource: (name: string, uri: string, config: Record<string, unknown>) => {
      registered = { ...config, uri, name } as T & AppResource
      return registered as never
    },
  } as unknown as Pick<McpServer, 'registerResource'>
  registerAppResource(server as never, resource.name, resource.uri, resource as never, (() => read()) as never)
  const entry: T & AppResource = registered ?? resource
  if (!RESOURCES.some((r) => r.uri === entry.uri)) RESOURCES.push(entry)
  READERS.set(entry.uri, read)
  return entry
}

/** The ui:// resources in registration order. */
export const appResources = (): AppResource[] => [...RESOURCES]

/** The resources/read answer for a registered ui:// resource, or null when this server serves no such URI. */
export function readAppResource(uri: string): AppResourceContents | null {
  const read = READERS.get(uri)
  return read ? read() : null
}

/**
 * Whether the client advertised the MCP Apps extension with an HTML MIME type in its capabilities. The spec says a
 * server SHOULD check this before it expects a host to render a View; the board always returns text fallbacks and
 * keeps the UI metadata in tools/list, so a host without the extension still gets the same tools and answers.
 */
export function clientSupportsUi(capabilities: Parameters<typeof getUiCapability>[0]): boolean {
  return !!getUiCapability(capabilities)?.mimeTypes?.includes(RESOURCE_MIME_TYPE)
}
