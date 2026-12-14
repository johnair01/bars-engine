import { loadKey } from './crypto'
import { readConfig } from './google'
import { prismaStore } from './store'
import type { Deps } from './attach'

/** Throws a plain Error when the environment is not configured; routes turn that into a 503. */
export function liveDeps(origin: string): Deps {
  return {
    store: prismaStore,
    fetch,
    cfg: readConfig(process.env, origin),
    key: loadKey(process.env.PLAYER_DRIVE_TOKEN_KEY),
  }
}
