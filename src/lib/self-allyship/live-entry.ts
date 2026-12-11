/** Entry for the playable page: exposes the real resolver, recipe and receipt to the page as window.SA. */
import * as resolver from './resolver'
import * as recipe from './recipe'
import * as receipt from './receipt'

;(globalThis as unknown as { SA: unknown }).SA = { ...resolver, ...recipe, ...receipt }
