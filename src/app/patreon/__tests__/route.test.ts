import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, PATREON_DEMO_PATH } from '../route'

describe('GET /patreon', () => {
  it('sends a visitor to the Patreon demo walk in one hop', () => {
    const res = GET(new NextRequest('https://bars-engine.vercel.app/patreon'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://bars-engine.vercel.app' + PATREON_DEMO_PATH)
  })
})
