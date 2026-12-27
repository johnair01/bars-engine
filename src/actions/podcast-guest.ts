'use server'

import { db } from '@/lib/db'
import { sendEmail } from '@/lib/email/send'
import { PODCAST_GUEST_RECEIPT, podcastGuestSchema } from '@/lib/podcast-guest/schema'

export type PodcastGuestFormState =
  | { ok: true; message: string }
  | { ok: false; message: string; values: Record<string, string> }
  | null

function value(formData: FormData, key: string): string {
  const entry = formData.get(key)
  return typeof entry === 'string' ? entry : ''
}

export async function submitPodcastGuest(
  _previous: PodcastGuestFormState,
  formData: FormData,
): Promise<PodcastGuestFormState> {
  const parsed = podcastGuestSchema.safeParse({
    name: value(formData, 'name'),
    pronouns: value(formData, 'pronouns'),
    email: value(formData, 'email'),
    work: value(formData, 'work'),
    topic: value(formData, 'topic'),
    availability: value(formData, 'availability'),
    situation: value(formData, 'situation'),
    links: value(formData, 'links'),
    consent: formData.get('consent') === 'on' ? true : false,
    website: value(formData, 'website'),
  })

  if (!parsed.success) {
    // React clears an uncontrolled form after an action, so hand the typed values back to refill it.
    const values: Record<string, string> = {}
    for (const key of ['name', 'pronouns', 'email', 'work', 'topic', 'availability', 'situation', 'links']) {
      values[key] = value(formData, key)
    }
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
      values,
    }
  }

  // A hidden field catches simple form bots without inconveniencing a guest.
  if (parsed.data.website) {
    return { ok: true, message: PODCAST_GUEST_RECEIPT }
  }

  const { name, pronouns, email, work, topic, availability, situation, links } = parsed.data

  // The record is the source of truth the owner reviews. It is private: no public page reads it.
  try {
    await db.podcastGuestRequest.create({
      data: {
        name,
        pronouns: pronouns || null,
        contact: email,
        work,
        topics: topic,
        situation: situation || null,
        links: links || null,
        availability,
        consent: true,
      },
    })
  } catch (error) {
    console.error('[podcast-guest] could not store the request', error)
    return {
      ok: false,
      message: 'That did not save. Email wendell@masteringallyship.com instead.',
      values: { name, pronouns: pronouns ?? '', email, work, topic, availability, situation: situation ?? '', links: links ?? '' },
    }
  }

  // Best-effort heads-up to the owner. The request is already stored, so a mail failure is not the guest's problem.
  const safeName = name.replace(/[\r\n]+/g, ' ').trim()
  const result = await sendEmail({
    to: 'wendell@masteringallyship.com',
    subject: `Podcast guest request: ${safeName}`,
    replyTo: email,
    text: `A new guest request is waiting for your review at /admin/podcast-guests.\n\nFrom: ${safeName}`,
    tags: [{ name: 'form', value: 'podcast-guest' }],
  }).catch((error) => ({ ok: false, skipped: false, error }))
  if (!result.ok || ('skipped' in result && result.skipped)) {
    console.error('[podcast-guest] owner notification was not sent', result)
  }

  return { ok: true, message: PODCAST_GUEST_RECEIPT }
}
