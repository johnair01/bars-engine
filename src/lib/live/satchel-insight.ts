import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'

export const satchelSelect = {
  id: true, title: true, description: true, type: true, createdAt: true,
  seedMetabolization: true, inputs: true,
  assets: {
    where: { type: 'bar_attachment' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, url: true, mimeType: true },
  },
} satisfies Prisma.CustomBarSelect

type Bar = Prisma.CustomBarGetPayload<{ select: typeof satchelSelect }>

export function satchelCard(bar: Bar) {
  const revision = createHash('sha256').update(JSON.stringify([
    // Already-issued grants were insight-only. Preserve their exact revision,
    // while separating every other BAR type so the legacy pin cannot authorize one.
    ...(bar.type === 'insight' ? [] : ['satchel-card-type-v1', bar.type]),
    bar.id, bar.title, bar.description, bar.createdAt.toISOString(),
    bar.seedMetabolization, bar.inputs, bar.assets,
  ])).digest('hex')
  return { id: bar.id, type: bar.type, title: bar.title, description: bar.description, revision, media: bar.assets }
}

export const eligibleInsight = {
  // BAR type is preserved in the card and revision, not an eligibility gate.
  status: 'active', visibility: 'private',
  archivedAt: null, mergedIntoId: null, isSystem: false, claimedById: null, gardenId: null,
}

export function grantedCards(grants: { creatorId: string; bar: Bar & { creatorId: string }; revision: string; includePrivatePhotos: boolean }[]) {
  return grants.flatMap(({bar, creatorId, revision, includePrivatePhotos}) => {
    if (!creatorId || creatorId !== bar.creatorId) return []
    const card = satchelCard(bar)
    // A recipient sees only content-addressed images behind the authenticated photo endpoint.
    const media = card.media.filter(m => includePrivatePhotos === true && /^photo-[0-9a-f]{64}$/.test(m.id) &&
      m.url === '/api/assets/private-photo?id=' + m.id && /^image\/(jpeg|png|gif|webp)$/.test(m.mimeType ?? ''))
    return card.revision === revision ? [{ ...card, media, custody: 'satchel-read' as const }] : []
  })
}

export const grantSelect = {
  creatorId: true, includePrivatePhotos: true, revision: true,
  bar: { select: { ...satchelSelect, creatorId: true } },
} satisfies Prisma.SatchelInsightGrantSelect
