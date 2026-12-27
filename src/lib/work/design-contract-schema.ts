/**
 * The design contract's shape, read from the JSON Schema that backend/app/contracts generates from the Pydantic models
 * (backend/app/contracts/schema/design-contract.schema.json, written by `python -m app.contracts.schema`). The gate
 * checks a submitted contract against that file, so a change to the Python models changes what the gate accepts, with
 * no second copy of the rules here.
 *
 * This is a shape check, not a full JSON Schema validator: required fields, no unknown top-level fields, the entity kind
 * and surface enums, and each rule's discriminator kind. The full validation stays in Python, where the box runs it.
 */
import schema from '../../../backend/app/contracts/schema/design-contract.schema.json'

type Json = Record<string, unknown>
const props = (schema as Json).properties as Json
const enumOf = (v: unknown): string[] => (Array.isArray((v as Json)?.enum) ? ((v as Json).enum as string[]) : [])

export const CONTRACT_REQUIRED = ((schema as Json).required as string[]) ?? []
export const CONTRACT_FIELDS = Object.keys(props)
export const ENTITY_KINDS = enumOf(props.entity_kind)
export const SURFACES = enumOf((props.surfaces as Json).items)
export const RULE_KINDS = Object.keys((((props.rules as Json).items as Json).discriminator as Json).mapping as Json)

export type ContractShape = { ok: true; contractId: string; version: string; entityKind: string } | { ok: false; errors: string[] }

export function checkContractShape(c: unknown): ContractShape {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, errors: ['the contract is not an object'] }
  const o = c as Json
  const errors: string[] = []
  for (const k of CONTRACT_REQUIRED) if (o[k] === undefined || o[k] === null) errors.push(`missing ${k}`)
  for (const k of Object.keys(o)) if (!CONTRACT_FIELDS.includes(k)) errors.push(`unknown field ${k}`)
  if (o.entity_kind !== undefined && !ENTITY_KINDS.includes(o.entity_kind as string)) errors.push(`entity_kind ${String(o.entity_kind)} is not one of ${ENTITY_KINDS.join(', ')}`)
  if (o.surfaces !== undefined) {
    if (!Array.isArray(o.surfaces) || !o.surfaces.length) errors.push('surfaces must list at least one surface')
    else for (const s of o.surfaces) if (!SURFACES.includes(s as string)) errors.push(`surface ${String(s)} is not one of ${SURFACES.join(', ')}`)
  }
  if (o.rules !== undefined) {
    if (!Array.isArray(o.rules) || !o.rules.length) errors.push('rules must hold at least one rule')
    else o.rules.forEach((r, i) => {
      const kind = r && typeof r === 'object' ? (r as Json).kind : undefined
      if (!RULE_KINDS.includes(kind as string)) errors.push(`rule ${i} has kind ${String(kind)}, not one of ${RULE_KINDS.join(', ')}`)
    })
  }
  if (typeof o.contract_id !== 'string' || !o.contract_id) errors.push('contract_id must be a string')
  if (errors.length) return { ok: false, errors }
  return { ok: true, contractId: o.contract_id as string, version: String(o.version), entityKind: o.entity_kind as string }
}
