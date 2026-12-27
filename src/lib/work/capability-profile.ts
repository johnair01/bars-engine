/**
 * Runtime operation profiles (capability-registry-001, follow-on A).
 *
 * A steward enables or revokes one named upstream operation at runtime. Each change and each refusal is one
 * AuditLog row; the current profile is the latest enable or revoke row per operation, so revocation takes effect on
 * the next call with no redeploy and no new table. Nothing here holds a secret: rows carry the operation name, mode,
 * the steward's player id and a short reason.
 */
type Row = { id?: string; actorAdminId: string; action: string; targetType: string; targetId: string; payloadJson: string | null; createdAt: Date }
export interface AuditStore {
  auditLog: {
    create(args: { data: { actorAdminId: string; action: string; targetType: string; targetId: string; payloadJson: string } }): Promise<unknown>
    findMany(args: { where: { targetType: string; action?: { in: string[] }; targetId?: string }; orderBy: { createdAt: 'asc' | 'desc' }; take?: number }): Promise<Row[]>
  }
}

export const OPERATION_TARGET = 'capability_operation'
export type OperationMode = 'read' | 'write'
export type OperationEntry = { operation: string; mode: OperationMode; by: string; at: string; reason: string }
export class CapabilityRefusal extends Error {}

const NAME = /^[A-Za-z0-9_.-]{1,80}$/
const key = (service: string, tool: string) => service + ':' + tool
function cleanReason(reason: unknown): string {
  return typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}

async function record(db: AuditStore, actor: string, action: 'enable' | 'revoke' | 'refuse', target: string, payload: Record<string, unknown>) {
  await db.auditLog.create({ data: { actorAdminId: actor, action, targetType: OPERATION_TARGET, targetId: target, payloadJson: JSON.stringify(payload) } })
}

/** The current profile for one service: operations whose latest change is an enable. */
export async function currentProfile(db: AuditStore, service: string): Promise<OperationEntry[]> {
  const rows = await db.auditLog.findMany({ where: { targetType: OPERATION_TARGET, action: { in: ['enable', 'revoke'] } }, orderBy: { createdAt: 'asc' } })
  const live = new Map<string, OperationEntry>()
  for (const r of rows) {
    if (!r.targetId.startsWith(service + ':')) continue
    if (r.action === 'revoke') { live.delete(r.targetId); continue }
    let p: { mode?: string; reason?: string } = {}
    try { p = JSON.parse(r.payloadJson || '{}') } catch { /* unreadable payload enables nothing wider than read */ }
    live.set(r.targetId, { operation: r.targetId.slice(service.length + 1), mode: p.mode === 'write' ? 'write' : 'read', by: r.actorAdminId, at: r.createdAt.toISOString(), reason: p.reason || '' })
  }
  return [...live.values()]
}

/** A steward enables or revokes. The caller has already proved the steward grant. */
export async function changeProfile(db: AuditStore, service: string, steward: string, args: Record<string, unknown>): Promise<unknown> {
  if (Object.keys(args).some(k => !['action', 'tool', 'mode', 'reason'].includes(k))) throw new CapabilityRefusal('Unknown argument. Allowed: action, tool, mode, reason.')
  if (args.action === 'list') return { operations: await currentProfile(db, service) }
  if (args.action !== 'enable' && args.action !== 'revoke') throw new CapabilityRefusal('action must be list, enable or revoke.')
  if (typeof args.tool !== 'string' || !NAME.test(args.tool)) throw new CapabilityRefusal('tool must be an operation name of letters, digits, _ . - (80 at most).')
  const reason = cleanReason(args.reason)
  if (!reason) throw new CapabilityRefusal('A reason is required so the audit row says why.')
  const target = key(service, args.tool)
  if (args.action === 'revoke') {
    await record(db, steward, 'revoke', target, { reason })
    return { revoked: args.tool }
  }
  // State-changing operations stay explicit: write mode must be named, and defaults never widen to it.
  if (args.mode !== 'read' && args.mode !== 'write') throw new CapabilityRefusal('mode must be "read" or "write"; name write explicitly for an operation that changes state.')
  await record(db, steward, 'enable', target, { mode: args.mode, reason })
  return { enabled: args.tool, mode: args.mode }
}

/** Gate one call. Refusals are audited and name what to do next. */
export async function authorizeOperation(db: AuditStore, service: string, caller: string, tool: string, confirm: unknown): Promise<void> {
  const refuse = async (code: string, message: string): Promise<never> => {
    await record(db, caller, 'refuse', key(service, NAME.test(tool) ? tool : '(invalid)'), { code })
    throw new CapabilityRefusal(message)
  }
  if (!NAME.test(tool)) return refuse('invalid-name', 'Operation name is not valid.')
  const entry = (await currentProfile(db, service)).find(e => e.operation === tool)
  if (!entry) return refuse('not-enabled', `Operation ${tool} is not enabled. A steward enables it with ${service}_profile {action:"enable", tool:"${tool}", mode, reason}.`)
  if (entry.mode === 'write' && confirm !== 'state-change') return refuse('confirm-required', `Operation ${tool} changes state. Repeat the call with confirm:"state-change".`)
}
