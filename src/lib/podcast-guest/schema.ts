import { z } from 'zod'

/** Shown to the guest only after the owner approves their request. Never auto-sent. */
export const PODCAST_BOOKING_URL = 'https://calendly.com/wendell-britt/podcast-recording'

export const podcastGuestSchema = z.object({
  name: z.string().trim().min(1, 'Tell me the name you want said on air.').max(120),
  pronouns: z.string().trim().max(80).optional(),
  email: z.string().trim().email('Enter a working email address.').max(254),
  work: z.string().trim().min(1, 'Tell me where you work or what you do.').max(300),
  topic: z.string().trim().min(1, 'Tell me what you would want to talk about.').max(1500),
  availability: z
    .string()
    .trim()
    .min(1, 'Tell me when you are usually free to record.')
    .max(500),
  situation: z.string().trim().max(1500).optional(),
  links: z.string().trim().max(1500).optional(),
  consent: z.literal(true, { message: 'Tick the box so I know you are fine with this.' }),
  website: z.string().max(500).optional(),
})

export type PodcastGuestInput = z.infer<typeof podcastGuestSchema>

/** The guest-facing text after a send. It promises a reply, not a booking. */
export const PODCAST_GUEST_RECEIPT =
  "Got it. I read every request myself. If it's a fit, I'll email you a link to book a recording time."

export function bookingMailto(email: string, name: string): string {
  const subject = encodeURIComponent('Booking your podcast recording')
  const body = encodeURIComponent(
    `Hi ${name},\n\nThanks for your request. Pick a recording time here: ${PODCAST_BOOKING_URL}\n`,
  )
  return `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}?subject=${subject}&body=${body}`
}
