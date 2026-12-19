import { describe, expect, it } from 'vitest'
import { KNOWN_TOOLS, PAID_TOOLS, signTool, verifyTool } from '../signing'

const SECRET = 'test-secret'
const GUEST = 'k3m9x2p7qa4c'

describe('patreon demo tool signing', () => {
  it('ships with an empty paid list (his ruling: no tool is paid yet)', () => {
    expect(PAID_TOOLS).toEqual([])
  })

  it('signs nothing while the paid list is empty', () => {
    for (const t of KNOWN_TOOLS) expect(signTool(SECRET, GUEST, t)).toBeNull()
  })

  it('a forged return link does not grant the hoe', () => {
    expect(verifyTool(SECRET, GUEST, 'hoe', 'forged')).toBe(false)
    expect(verifyTool(SECRET, GUEST, 'hoe', undefined)).toBe(false)
    expect(verifyTool(SECRET, GUEST, 'hoe', signTool(SECRET, GUEST, 'hoe', ['hoe']))).toBe(false) // even a real signature grants nothing while the list is empty
  })

  it('once a tool is on the list, only its real signature for that guest grants it', () => {
    const paid = ['hoe']
    const sig = signTool(SECRET, GUEST, 'hoe', paid)
    expect(sig).toBeTruthy()
    expect(verifyTool(SECRET, GUEST, 'hoe', sig, paid)).toBe(true)
    expect(verifyTool(SECRET, 'aaaaaaaaaaaa', 'hoe', sig, paid)).toBe(false)
    expect(verifyTool(SECRET, GUEST, 'hoe', 'forged', paid)).toBe(false)
    expect(verifyTool('other-secret', GUEST, 'hoe', sig, paid)).toBe(false)
    expect(signTool(SECRET, GUEST, 'axe', paid)).toBeNull() // a free tool is never signed
  })

  it('signs nothing without a secret or for an unknown tool', () => {
    expect(signTool(undefined, GUEST, 'hoe', ['hoe'])).toBeNull()
    expect(signTool(SECRET, GUEST, 'sword', ['sword'])).toBeNull()
  })
})
