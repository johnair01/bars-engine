import { db } from '@/lib/db'
import type { Store } from './attach'

export const prismaStore: Store = {
  grantFor: (playerId) =>
    db.playerDriveGrant.findUnique({
      where: { playerId },
      select: { encryptedRefreshToken: true, revokedAt: true },
    }),
  barCreator: async (barId) =>
    (await db.customBar.findUnique({ where: { id: barId }, select: { creatorId: true } }))?.creatorId ?? null,
  createAsset: ({ ownerId, barId, mimeType, metadata }) =>
    db.asset.create({
      data: {
        type: 'player_drive_png',
        url: '',
        mimeType,
        metadataJson: JSON.stringify(metadata),
        ownerId,
        customBarId: barId,
      },
      select: { id: true },
    }),
  setAssetUrl: async (id, url) => {
    await db.asset.update({ where: { id }, data: { url } })
  },
}
