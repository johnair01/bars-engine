import { describe, expect, it } from 'vitest'
import { allowedHomesteadRequest } from '../account-bridge'

describe('Homestead account relay', () => {
  it('allows only the scoped receiver and an exact BAR read', () => {
    expect(allowedHomesteadRequest('GET', '/api/homestead')).toBe(true)
    expect(allowedHomesteadRequest('POST', '/api/homestead')).toBe(true)
    expect(allowedHomesteadRequest('GET', '/api/homestead?barId=c' + 'a'.repeat(24))).toBe(true)
    for (const path of ['/api/between/farm', '/api/homestead?playerId=other', '/api/homestead?barId=c' + 'a'.repeat(24) + '&playerId=other', '/api/homestead/../mcp', 'https://evil.test/api/homestead']) {
      expect(allowedHomesteadRequest('GET', path)).toBe(false)
    }
    expect(allowedHomesteadRequest('POST', '/api/homestead?barId=c' + 'a'.repeat(24))).toBe(false)
  })
})
