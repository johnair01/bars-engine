/** Entry for the playable oracle page: exposes the real oracle and receipt code as window.SO. */
import * as oracle from './oracle'
import * as recipe from './recipe'
;(globalThis as unknown as { SO: unknown }).SO = { ...oracle, DOMAIN_KEYS: recipe.DOMAIN_KEYS, DOMAIN_LABELS: recipe.DOMAIN_LABELS }
