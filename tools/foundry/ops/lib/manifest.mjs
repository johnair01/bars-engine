/**
 * The browser-verify test manifest: what one run is allowed to do, checked before a browser opens.
 *
 * Everything here is pure — no fs, no git, no browser — so the rules can be tested on CI without Chromium, and so a
 * manifest's problems are all named before anything expensive happens. `browser_verify.mjs` is the only part that
 * needs a browser.
 *
 * A step kind is a closed set. A manifest cannot ask for code to be evaluated, a command to be run or a URL to be
 * opened that this file does not name, which is what keeps an operation picked up from a queue from being a shell
 * (`.specify/specs/foundry-bridge-003`, FR-012).
 */

/** The two viewports every run uses. Registry values, not manifest choices (FR-004). */
export const VIEWPORTS = {
  desktop: { width: 1280, height: 800, deviceScaleFactor: 2, isMobile: false, hasTouch: false },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}

/** The ceilings. A manifest past any of these does not validate (FR-011). */
export const LIMITS = {
  journeys: 8,
  stepsPerJourney: 40,
  assertions: 120,
  accounts: 3,
  waitMs: 5000,
  stepTimeoutMs: 30000,
  gotoTimeoutMs: 60000,
  fontTimeoutMs: 20000,
  budgetSeconds: 900,
}

/**
 * The closed step set. `required` and `optional` name the fields a step may carry besides `kind`, `name` and
 * `timeout`; any other field is refused.
 */
export const STEP_KINDS = {
  goto: { required: ['path'], optional: ['expectStatus'] },
  fonts: { required: [], optional: [] },
  webgl: { required: [], optional: ['selector'] },
  selector: { required: ['selector'], optional: ['state'] },
  text: { required: ['selector'], optional: ['contains', 'excludes', 'equals', 'matches'] },
  count: { required: ['selector'], optional: ['equals', 'min', 'max'] },
  click: { required: ['selector'], optional: [] },
  fill: { required: ['selector', 'value'], optional: [] },
  press: { required: ['selector', 'key'], optional: [] },
  url: { required: ['matches'], optional: [] },
  reload: { required: [], optional: [] },
  wait: { required: ['ms'], optional: [] },
  noPageErrors: { required: [], optional: [] },
  noConsoleErrors: { required: [], optional: ['ignore'] },
  noHorizontalScroll: { required: [], optional: [] },
  shot: { required: [], optional: ['label'] },
  cameraDrag: { required: [], optional: [] },
  cameraZoom: { required: [], optional: [] },
}

/** A step's own fields, whatever its kind. */
const COMMON_STEP_FIELDS = ['kind', 'name', 'timeout']

const SELECTOR_STATES = ['attached', 'detached', 'visible', 'hidden']
const SLUG = /^[a-z0-9][a-z0-9-]{1,60}$/
const PLAYER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,60}$/
const COMMIT = /^[0-9a-f]{40}$/
const HEAD = 'HEAD'

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = value => typeof value === 'string' && value.trim() !== ''

/** The name a step's assertion carries, so a receipt can name it (FR-005). */
export function assertionName(journeyName, index, step) {
  return step.name ? `${journeyName}/${step.name}` : `${journeyName} #${index + 1} ${step.kind}`
}

/** Every assertion name a manifest will produce, in order. The receipt's `expected` count comes from here. */
export function assertionNames(manifest) {
  return (manifest.journeys ?? []).flatMap(journey =>
    (journey.steps ?? []).map((step, index) => assertionName(journey.name, index, step)),
  )
}

/**
 * Validate a manifest. Answers `{ok, problems}`; `problems` names every fault it found, not just the first, so a run
 * that refuses says everything a caller needs in one message.
 */
export function validateManifest(manifest) {
  const problems = []
  const add = message => problems.push(message)

  if (!isObject(manifest)) return { ok: false, problems: ['the manifest is not a JSON object'] }

  if (manifest.manifestVersion !== 1) add('manifestVersion must be 1')
  if (manifest.operation !== 'browser-verify') add("operation must be 'browser-verify'")
  if (!isText(manifest.id) || !SLUG.test(manifest.id)) add('id must be a slug: lower case letters, digits and hyphens, 2 to 61 characters')
  if (!isText(manifest.ticketId)) add('ticketId must name the work ticket this run belongs to')
  // HEAD lets one registered run verify whatever commit the caller checked out; the receipt still names the sha.
  if (!isText(manifest.commit) || !(COMMIT.test(manifest.commit) || manifest.commit === HEAD)) add(`commit must be the 40 characters of the commit this run verifies, or ${HEAD} for the commit that is checked out`)
  if (manifest.repo !== undefined && !isText(manifest.repo)) add('repo, when given, must be a string like johnair01/bars-engine')
  if (manifest.hosts !== undefined && !(Array.isArray(manifest.hosts) && manifest.hosts.every(isText))) {
    add('hosts, when given, must be a list of host names')
  }

  const accounts = isObject(manifest.accounts) ? Object.entries(manifest.accounts) : []
  if (manifest.profile !== undefined && manifest.profile !== 'public-spatial') add('unknown profile')
  const anonymous = manifest.profile === 'public-spatial'
  if (anonymous && accounts.length) add('public spatial profile cannot carry accounts')
  if (!anonymous && accounts.length === 0) add('accounts must name at least one fixture account')
  if (accounts.length > LIMITS.accounts) add(`accounts carries ${accounts.length} entries; the limit is ${LIMITS.accounts}`)
  for (const [key, account] of accounts) {
    if (!SLUG.test(key)) add(`accounts key '${key}' must be a slug`)
    if (!isObject(account)) { add(`accounts.${key} must be an object`); continue }
    if (!isText(account.playerId) || !PLAYER_ID.test(account.playerId)) {
      add(`accounts.${key}.playerId must name a fixture player (letters, digits, dot, dash, underscore)`)
    }
  }

  if (!Array.isArray(manifest.journeys) || manifest.journeys.length === 0) {
    add('journeys must be a non-empty list')
    return { ok: problems.length === 0, problems }
  }
  if (manifest.journeys.length > LIMITS.journeys) add(`journeys carries ${manifest.journeys.length}; the limit is ${LIMITS.journeys}`)

  const seenJourneys = new Set()
  let assertions = 0
  manifest.journeys.forEach((journey, j) => {
    const where = `journeys[${j}]`
    if (!isObject(journey)) { add(`${where} must be an object`); return }
    if (!isText(journey.name) || !SLUG.test(journey.name)) add(`${where}.name must be a slug`)
    else if (seenJourneys.has(journey.name)) add(`${where}.name '${journey.name}' is used twice`)
    else seenJourneys.add(journey.name)

    if (anonymous ? journey.account !== undefined : (!isText(journey.account) || !accounts.some(([key]) => key === journey.account))) {
      add(`${where}.account must name one of accounts: ${accounts.map(([key]) => key).join(', ') || 'none'}`)
    }
    if (!isText(journey.viewport) || !Object.hasOwn(VIEWPORTS, journey.viewport)) {
      add(`${where}.viewport must be one of ${Object.keys(VIEWPORTS).join(', ')}`)
    }
    if (journey.evidence !== undefined && typeof journey.evidence !== 'boolean') add(`${where}.evidence, when given, must be true or false`)

    if (!Array.isArray(journey.steps) || journey.steps.length === 0) { add(`${where}.steps must be a non-empty list`); return }
    if (anonymous) {
      const camera = journey.steps.filter(s => s && ['shot','cameraDrag','cameraZoom'].includes(s.kind)).map(s => s.kind === 'shot' ? s.label : s.kind)
      if (JSON.stringify(camera) !== JSON.stringify(['front','cameraDrag','side','cameraZoom','detail'])) add(`${where}: required front/drag/side/zoom/detail sequence`)
      if (journey.viewport !== 'mobile' || journey.evidence !== false) add(`${where}: spatial profile requires mobile viewport and exactly three explicit shots`)
    }
    if (journey.steps.length > LIMITS.stepsPerJourney) add(`${where}.steps carries ${journey.steps.length}; the limit is ${LIMITS.stepsPerJourney}`)
    assertions += journey.steps.length

    const seenNames = new Set()
    journey.steps.forEach((step, s) => {
      const at = `${where}.steps[${s}]`
      if (!isObject(step)) { add(`${at} must be an object`); return }
      const spec = STEP_KINDS[step.kind]
      if (!spec) { add(`${at}.kind '${String(step.kind)}' is not one of ${Object.keys(STEP_KINDS).join(', ')}`); return }

      if (anonymous && !['goto','fonts','webgl','selector','wait','shot','noPageErrors','noConsoleErrors','cameraDrag','cameraZoom'].includes(step.kind)) add(`${at}: step not allowed in public spatial profile`)
      if (!anonymous && ['cameraDrag','cameraZoom'].includes(step.kind)) add(`${at}: camera steps require public spatial profile`)
      const allowed = new Set([...COMMON_STEP_FIELDS, ...spec.required, ...spec.optional])
      for (const field of Object.keys(step)) if (!allowed.has(field)) add(`${at}.${field} is not a field a ${step.kind} step takes`)

      for (const field of spec.required) {
        if (step[field] === undefined) add(`${at}.${field} is required for a ${step.kind} step`)
      }
      if (step.name !== undefined) {
        if (!isText(step.name) || step.name.length > 50) add(`${at}.name must be a string of 1 to 50 characters`)
        else if (seenNames.has(step.name)) add(`${at}.name '${step.name}' is used twice in ${journey.name}`)
        else seenNames.add(step.name)
      }
      if (step.timeout !== undefined && !(Number.isInteger(step.timeout) && step.timeout >= 1000 && step.timeout <= LIMITS.stepTimeoutMs)) {
        add(`${at}.timeout must be whole milliseconds between 1000 and ${LIMITS.stepTimeoutMs}`)
      }
      if (step.selector !== undefined && !isText(step.selector)) add(`${at}.selector must be a CSS selector`)
      if (step.state !== undefined && !SELECTOR_STATES.includes(step.state)) add(`${at}.state must be one of ${SELECTOR_STATES.join(', ')}`)
      if (step.path !== undefined) {
        if (!isText(step.path) || !step.path.startsWith('/')) add(`${at}.path must be a path on the base URL, starting with /`)
        else if (step.path.startsWith('//') || step.path.includes('\\') || step.path.includes('://')) add(`${at}.path must be a path, not a URL; the base URL is the operation's to set`)
      }
      if (step.expectStatus !== undefined && !(Number.isInteger(step.expectStatus) && step.expectStatus >= 100 && step.expectStatus <= 599)) {
        add(`${at}.expectStatus must be an HTTP status between 100 and 599`)
      }
      if (step.ms !== undefined && !(Number.isInteger(step.ms) && step.ms >= 0 && step.ms <= LIMITS.waitMs)) {
        add(`${at}.ms must be whole milliseconds between 0 and ${LIMITS.waitMs}`)
      }
      if (step.matches !== undefined) {
        if (!isText(step.matches)) add(`${at}.matches must be a regular expression as a string`)
        else { try { new RegExp(step.matches) } catch { add(`${at}.matches is not a valid regular expression`) } }
      }
      for (const field of ['contains', 'excludes', 'equals', 'value', 'key', 'label']) {
        if (step[field] !== undefined && !isText(step[field])) add(`${at}.${field} must be a non-empty string`)
      }
      if (step.ignore !== undefined) {
        if (!Array.isArray(step.ignore) || !step.ignore.every(isText)) add(`${at}.ignore must be a list of regular expressions`)
        else if (step.ignore.length > 10) add(`${at}.ignore carries ${step.ignore.length} patterns; the limit is 10`)
        else for (const pattern of step.ignore) { try { new RegExp(pattern) } catch { add(`${at}.ignore holds '${pattern}', which is not a valid regular expression`) } }
      }
      if (step.kind === 'text') {
        if (['contains', 'excludes', 'equals', 'matches'].every(f => step[f] === undefined)) {
          add(`${at} must hold one of contains, excludes, equals or matches`)
        }
      }
      if (step.kind === 'count') {
        if (['equals', 'min', 'max'].every(f => step[f] === undefined)) add(`${at} must hold one of equals, min or max`)
        for (const field of ['min', 'max']) {
          if (step[field] !== undefined && !(Number.isInteger(step[field]) && step[field] >= 0)) add(`${at}.${field} must be a whole number, zero or more`)
        }
      }
    })
  })

  if (assertions > LIMITS.assertions) add(`the manifest carries ${assertions} assertions; the limit is ${LIMITS.assertions}`)
  if (assertions === 0) add('the manifest carries no assertions')

  return { ok: problems.length === 0, problems }
}
