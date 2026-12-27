// Issues a spend approval for one quote and one idempotency key. Run by the approver, never by the requesting client.
//   BOX_GPU_APPROVAL_SECRET=... npx tsx scripts/box-gpu-approve.ts <quote.json> <idempotencyKey> <maxUsd> [ttlMinutes=30]
import { readFileSync } from 'node:fs'
import { signApproval } from '../src/lib/work/remote-gpu/approval'
const [file, jobKey, usd, ttl = '30'] = process.argv.slice(2)
const quote = JSON.parse(readFileSync(file, 'utf8'))
const maxUsd = Number(usd)
if (!jobKey || !(maxUsd > 0) || maxUsd < quote.allInCeilingUsd) { console.error('maxUsd must cover the quoted all-in ceiling ' + quote.allInCeilingUsd); process.exit(2) }
console.log(JSON.stringify(signApproval(process.env.BOX_GPU_APPROVAL_SECRET || '', { quoteId: quote.quoteId, jobKey, maxUsd, expiresAt: Date.now() + Number(ttl) * 60000, approver: process.env.BOX_GPU_APPROVER || 'approver' }), null, 2))
