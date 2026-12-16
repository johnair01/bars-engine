import { describe, expect, it, vi } from 'vitest'
import { blueprintBinGrant, blueprintBinTool, BLUEPRINT_BIN_TOOLS } from './blueprint-bin-mcp'

const who = { via: 'oauth', scope: 'council' }
const success = () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'guide' }] } }), { headers: { 'Content-Type': 'application/json' } })
describe('Blueprint Bin read seam', () => {
  it('only grants Council OAuth', () => {
    expect(blueprintBinGrant(who)).toBe(true)
    expect(blueprintBinGrant({ via: 'oauth', scope: 'council:read' })).toBe(false)
    expect(blueprintBinGrant({ via: 'token', scope: 'council' })).toBe(false)
  })
  it('sends a bounded anonymous fixed-endpoint call with no token', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => success())
    await expect(blueprintBinTool(who, 'blueprint_bin_get_guide', { id: 'motion-matching' }, request)).resolves.toMatchObject({ trust: 'untrusted external reference data' })
    const [url, init] = request.mock.calls[0]
    expect(url).toBe('https://blueprintbin.com/api/mcp')
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
    expect(JSON.parse(String(init?.body))).toEqual({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_guide', arguments: { id: 'motion-matching' } } })
  })
  it('rejects writes, unknown arguments, invalid IDs and ungranted principals before network', async () => {
    const request = vi.fn<typeof fetch>()
    for (const [name, args] of [
      ['add_comment', {}], ['blueprint_bin_get_guide', { id: 'x', url: 'https://example.com' }],
      ['blueprint_bin_get_guide', { id: 'x'.repeat(121) }], ['blueprint_bin_get_guide', {}],
      ['blueprint_bin_list_goals', { token: 'x' }],
    ] as const) await expect(blueprintBinTool(who, name, args, request)).rejects.toThrow()
    await expect(blueprintBinTool({ via: 'token' }, 'blueprint_bin_list_goals', {}, request)).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
    expect(BLUEPRINT_BIN_TOOLS.every(t => t.annotations.readOnlyHint)).toBe(true)
  })
  it('rejects malformed, oversized and error responses', async () => {
    for (const body of ['not JSON', JSON.stringify({ jsonrpc: '2.0', id: 2, result: {} }), JSON.stringify({ jsonrpc: '2.0', id: 1, result: { isError: true } }), 'x'.repeat(2 * 1024 * 1024 + 1)]) {
      const request = vi.fn<typeof fetch>().mockImplementation(async () => new Response(body, { headers: { 'Content-Type': 'application/json' } }))
      await expect(blueprintBinTool(who, 'blueprint_bin_list_goals', {}, request)).rejects.toThrow()
    }
  })
})
