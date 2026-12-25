import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { stripAtlasRows, stripDialects } from '../lib/strip-copy'
import { atlasDigest } from '../../src/lib/ucg/core'
import { UNRESOLVED, auditDeck, capabilityVariance, runChecks } from '../../src/lib/ucg/qualify'
const out = process.env.UCG_OUT || path.resolve(__dirname, '../../public/ucg-foundry-001')
fs.mkdirSync(out, { recursive: true })
const r = runChecks()
const audit = auditDeck(r.deck)
const variance = capabilityVariance(r.deck)
const atlas = { version: 'ucg-atlas/0.1.0', deck: { slug: 'allyship-deck', version: r.deck.version }, digest: atlasDigest(r.rows), rows: stripAtlasRows(r.rows) }
fs.writeFileSync(path.join(out, 'atlas.json'), JSON.stringify(atlas, null, 1))
fs.writeFileSync(path.join(out, 'audit.json'), JSON.stringify({ byCategory: audit.byCategory, cardsByCategory: audit.cardsByCategory, hitCount: audit.hits.length, capabilityVarianceCount: variance.length }, null, 1))
fs.writeFileSync(path.join(out, 'dialects.json'), JSON.stringify({ schema: 'ucg-dialect/1', dialects: stripDialects(r.dialects) }, null, 1))
const data = JSON.stringify({ rows: stripAtlasRows(r.rows), dialects: stripDialects(r.dialects), digest: atlasDigest(r.rows), deckVersion: r.deck.version, deckSha: createHash('sha256').update(r.raw).digest('hex'), unresolved: UNRESOLVED, audit: audit.byCategory, auditCards: Object.fromEntries(Object.entries(audit.cardsByCategory).map(([k, v]) => [k, (v as string[]).length])) , variance: variance.length })
const html = fs.readFileSync(path.resolve(__dirname, 'page.html'), 'utf8').replace('/*DATA*/null', data.replace(/</g, '\\u003c'))
fs.writeFileSync(path.join(out, 'index.html'), html)
console.log('built', out, 'audit', audit.byCategory, 'variance', variance.length)
