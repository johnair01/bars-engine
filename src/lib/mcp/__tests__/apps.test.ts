import { describe, expect, it } from 'vitest'
import { appResource, appResources, appTool, clientSupportsUi, readAppResource, APP_MIME_TYPE, UI_EXTENSION_ID } from '../apps'

describe('MCP Apps server helpers', () => {
  it('normalises ui.resourceUri and keeps the deprecated flat key through registerAppTool', () => {
    const tool = appTool({
      name: 'demo_tool', title: 'Demo', description: 'A UI tool',
      inputSchema: { type: 'object' },
      _meta: { ui: { resourceUri: 'ui://demo/card.html', visibility: ['model', 'app'] } },
    })
    const meta = tool._meta as Record<string, unknown>
    expect(meta.ui).toEqual({ resourceUri: 'ui://demo/card.html', visibility: ['model', 'app'] })
    expect(meta['ui/resourceUri']).toBe('ui://demo/card.html')
    expect(tool.name).toBe('demo_tool')
    expect(tool.inputSchema).toEqual({ type: 'object' })
  })

  it('registers a resource with the MCP Apps MIME type and serves its read callback', () => {
    const uri = 'ui://demo/unit-card.html'
    const registered = appResource({
      uri, name: 'demo-card', title: 'Demo card', description: 'Demo', _meta: { ui: { csp: { resourceDomains: [] } } },
    }, () => ({ contents: [{ uri, mimeType: APP_MIME_TYPE, text: '<!doctype html>' }] }))
    expect(registered.mimeType).toBe('text/html;profile=mcp-app')
    expect(appResources().some((r) => r.uri === uri)).toBe(true)
    expect(readAppResource(uri)?.contents[0].mimeType).toBe('text/html;profile=mcp-app')
    expect(readAppResource('ui://demo/missing.html')).toBeNull()
  })

  it('reads the client UI capability from the MCP Apps extension and uses the spec extension id', () => {
    expect(UI_EXTENSION_ID).toBe('io.modelcontextprotocol/ui')
    expect(clientSupportsUi({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } })).toBe(true)
    expect(clientSupportsUi({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/plain'] } } })).toBe(false)
    expect(clientSupportsUi({})).toBe(false)
    expect(clientSupportsUi(undefined)).toBe(false)
  })
})
