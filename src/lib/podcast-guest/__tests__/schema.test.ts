import { describe, expect, it } from 'vitest'
import { PODCAST_BOOKING_URL, bookingMailto, podcastGuestSchema } from '../schema'

const base = {
  name: 'Sam Guest',
  email: 'sam@example.com',
  work: 'HR lead',
  topic: 'Where allyship breaks down at work',
  availability: 'Weekday mornings Pacific',
  consent: true,
}

describe('podcast guest request', () => {
  it('accepts a complete request', () => {
    expect(podcastGuestSchema.safeParse(base).success).toBe(true)
  })
  it('refuses without consent', () => {
    expect(podcastGuestSchema.safeParse({ ...base, consent: false }).success).toBe(false)
    expect(podcastGuestSchema.safeParse({ ...base, consent: undefined }).success).toBe(false)
  })
  it('refuses without availability', () => {
    expect(podcastGuestSchema.safeParse({ ...base, availability: '  ' }).success).toBe(false)
  })
  it('links to the real booking page, only through the owner mailto', () => {
    expect(PODCAST_BOOKING_URL).toBe('https://calendly.com/wendell-britt/podcast-recording')
    expect(bookingMailto('sam@example.com', 'Sam')).toContain(encodeURIComponent(PODCAST_BOOKING_URL))
  })
})
