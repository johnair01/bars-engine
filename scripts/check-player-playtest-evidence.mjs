#!/usr/bin/env node
/** A narrow claim gate; native game receipts and screenshots still need human review. */
import { readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const filename = process.argv[2]
if (!filename) {
  console.error('usage: node scripts/check-player-playtest-evidence.mjs <attempt.json>')
  process.exit(2)
}

const fail = (reason) => { throw new Error(`playtest not qualified: ${reason}`) }
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
const isDate = (value) => nonempty(value) && Number.isFinite(Date.parse(value))

try {
  const record = JSON.parse(readFileSync(filename, 'utf8'))
  const checkout = record.checkout ?? {}
  if (!nonempty(checkout.playerId) || !/^wa-test-[a-f0-9]+@test\.invalid$/.test(checkout.email ?? '')) {
    fail('missing disposable actor checkout')
  }
  if (!nonempty(checkout.environment) || !isDate(checkout.at)) fail('missing checkout environment or time')
  if (checkout.mode === 'recheckout' || record.previousCheckout !== undefined) {
    const previous = record.previousCheckout ?? {}
    if (checkout.mode !== 'recheckout' || previous.playerId !== checkout.playerId ||
      previous.email !== checkout.email || previous.environment !== checkout.environment ||
      !isDate(previous.at) || Date.parse(previous.at) >= Date.parse(checkout.at)) {
      fail('recheckout does not match the retained actor and earlier checkout')
    }
    if (!isDate(record.observedAt) || Date.parse(record.observedAt) < Date.parse(checkout.at)) {
      fail('recheckout observation predates the new checkout receipt')
    }
  }
  if (!nonempty(record.sceneUrl) || !isDate(record.observedAt)) fail('missing scene or observation time')
  if (!['ready', 'error', 'timeout'].includes(record.sceneState)) fail('scene has no terminal observation')
  if (!nonempty(record.screenshot)) fail('missing screenshot')
  const shot = resolve(dirname(resolve(filename)), record.screenshot)
  if (!statSync(shot).isFile()) fail('screenshot is not a file')
  if (record.sceneState !== 'ready') fail(`scene ended ${record.sceneState}`)

  const offer = record.offer ?? {}
  const action = record.action ?? {}
  const receipt = record.receipt ?? {}
  if (!nonempty(offer.digest) || !Array.isArray(offer.actions) || !offer.actions.includes(action.id)) {
    fail('action was not in the observed legal offer')
  }
  if (action.digest !== offer.digest) fail('action used a stale or missing digest')
  if (receipt.playerId !== checkout.playerId || receipt.action !== action.id || !nonempty(receipt.nextState)) {
    fail('missing native receipt for this actor and action')
  }
  console.log(`playtest evidence structurally qualified for ${checkout.playerId}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
