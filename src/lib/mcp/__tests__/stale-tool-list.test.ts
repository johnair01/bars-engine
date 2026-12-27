import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))

import { STALE_LIST_RECOVERY, unstaleMoveArgs, withStaleHint } from '@/lib/mcp/move-bar-tools'
import { serverVersion, toolListHash } from '@/lib/mcp/tool-catalog'
import { SERVER_VERSION } from '@/lib/mcp/council-route-core-a'

const V = '1.11.0+tools.abcdefabcdef'

describe('a log_move call from a chat holding an older tool list', () => {
  it('reads array and object fields sent as JSON text, and leaves the rest as they came', () => {
    const feedings = [{ face: 'regent', compost: 'rec-1', capability: 'c' }]
    const plot = { domain: 'SKILLFUL_ORGANIZING', campaign: 't' }
    const r = unstaleMoveArgs({ ticket: 't', move: 'growUp', result: 'r', feedings: JSON.stringify(feedings),
      plot: JSON.stringify(plot), builds: ['a.ts'], reached: 'planted', block: 'b' }, V)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.args.feedings).toEqual(feedings)
    expect(r.args.plot).toEqual(plot)
    expect(r.args.builds).toEqual(['a.ts'])
    expect(r.args.reached).toBe('planted')
    expect(r.args.block).toBe('b')
    expect(r.readAsJson.sort()).toEqual(['feedings', 'plot'])
  })

  it('changes nothing for a call from a current list', () => {
    const args = { ticket: 't', move: 'growUp', result: 'r', feedings: [{ face: 'sage' }] }
    const r = unstaleMoveArgs(args, V)
    expect(r).toEqual({ ok: true, args, readAsJson: [] })
  })

  it('refuses text that is not the published shape, naming the stale list, the version and the recovery', () => {
    for (const [field, value, shape] of [['feedings', 'not json', 'an array'], ['feedings', '{"face":"sage"}', 'an array'],
      ['plot', '[1]', 'an object']] as const) {
      const r = unstaleMoveArgs({ move: 'growUp', [field]: value }, V)
      expect(r.ok).toBe(false)
      if (r.ok) continue
      expect(r.error).toContain(`${field} came as text, and the server takes ${shape}`)
      expect(r.error).toContain(`older than the server's (version ${V})`)
      expect(r.error).toContain(STALE_LIST_RECOVERY)
      expect(r.error).toContain('Nothing was written')
    }
  })

  it('adds the recovery line once, only to a refusal that names a record field', () => {
    const hinted = withStaleHint('log_move refused: Grow Up names what it fed (feedings)', V)
    expect(hinted).toContain("If this chat's tool list has no feedings field")
    expect(withStaleHint(hinted, V)).toBe(hinted)
    expect(withStaleHint('log_move: t is not a ticket the store holds', V)).toBe('log_move: t is not a ticket the store holds')
    expect(withStaleHint('log_move refused: frame bar:x is not open', V)).toBe('log_move refused: frame bar:x is not open')
    expect(withStaleHint('log_move refused: Grow Up needs builds and feedings', V, ['builds']))
      .toContain('has no feedings field,')
    expect(withStaleHint('Open Up needs plot | rolled: {"q2":"Bliss"}', V).endsWith(' | rolled: {"q2":"Bliss"}')).toBe(true)
  })
})

describe('the version the server reports', () => {
  it('is the release with the tool list hash as build metadata, so it changes when the list changes', () => {
    expect(toolListHash()).toMatch(/^[0-9a-f]{12}$/)
    expect(serverVersion()).toBe(`${SERVER_VERSION}+tools.${toolListHash()}`)
  })

})

describe('the shared reader every tool call passes through', () => {
  it('reads only array and object fields, and lists the text it could not read', async () => {
    const { readOldForm } = await import('@/lib/mcp/stale-args')
    const old = readOldForm({ ids: '["a","b"]', spec: '{"k":1}', name: '["not","an","array"]', files: 'a.ts', n: 3 },
      { ids: 'array', spec: 'object', name: 'string', files: 'array', n: 'number' })
    expect(old.args).toEqual({ ids: ['a', 'b'], spec: { k: 1 }, name: '["not","an","array"]', files: 'a.ts', n: 3 })
    expect(old.readAsJson).toEqual(['ids', 'spec'])
    expect(old.unread).toEqual([{ field: 'files', type: 'array' }])
  })
})
