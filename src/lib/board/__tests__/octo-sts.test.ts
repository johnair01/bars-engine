import { describe, expect, it, vi } from 'vitest'
import { checkSignIn, claimsOf } from '../octo-sts'

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('octo sts sign-in check', () => {
  it('reads with the traded token and never answers it', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(answer(200, { token: 'ghs_secret' }))
      .mockResolvedValueOnce(answer(200, []))
    const out = await checkSignIn('o/r', 'vercel.jwt.sig', fetcher)
    expect(out).toEqual({ repo: 'o/r', exchange: 200, read: 200 })
    expect(fetcher.mock.calls[0][0]).toBe('https://octo-sts.dev/sts/exchange?scope=o%2Fr&identity=board-signin')
    expect(fetcher.mock.calls[1][1].headers.Authorization).toBe('Bearer ghs_secret')
    expect(JSON.stringify(out)).not.toContain('secret')
  })

  it('says why a refused exchange was refused and reads nothing', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(answer(403, { message: 'no trust policy' }))
    const out = await checkSignIn('o/r', 'vercel.jwt.sig', fetcher)
    expect(out).toMatchObject({ exchange: 403, why: expect.stringContaining('no trust policy') })
    expect(out.read).toBeUndefined()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('takes only the naming claims from the sign-in', () => {
    const jwt = `h.${Buffer.from(JSON.stringify({ iss: 'i', sub: 's', aud: 'a', user_id: 'u' })).toString('base64url')}.sig`
    expect(claimsOf(jwt)).toEqual({ iss: 'i', sub: 's', aud: 'a' })
    expect(claimsOf('junk')).toEqual({})
  })
})
