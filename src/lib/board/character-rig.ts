/**
 * The shared-skeleton floor for new characters (Wendell, 2026-12-01: NPCs are made whole in Tripo or Blender, then get
 * modular heads and hair; they share one skeleton so one set of clips drives every figure).
 *
 * The standard is the bone naming of the Vesper A2 rig that Tripo produced (79 joints, `BoneRoot > Hip > Pelvis`,
 * `L_`/`R_` prefixes, `Spine01`, `Spine02`, `Head`). Read from refine-embodiment-001/specimen/vesper.glb and its
 * variants, which agree. Tripo v3.0's Mixamo, Unity, Unreal and VRM options were not chosen because the rigs already
 * built differ from each of them.
 *
 * A row is a character row when it says so: `kind: 'character'`, `character: true`, `new_npc: true`, or a look with
 * `npc` or `character` naming a new figure. It then carries `rig` (a string naming the standard, or an object with the
 * rig's `bones`) and `provenance` (concept art, model source, skeleton). The exception "different route, same floor"
 * is `rig_exception`, a sentence saying what replaces the shared skeleton.
 */
export const RIG_STANDARD = 'tripo-vesper-a2'

/** The bones every figure on the shared skeleton has; the full rig also carries twist, share and finger bones. */
export const CORE_BONES = [
  'BoneRoot', 'Hip', 'Pelvis', 'Waist', 'Spine01', 'Spine02', 'Head',
  ...['L', 'R'].flatMap(s => ['Thigh', 'Calf', 'Foot', 'ToeBase', 'Clavicle', 'Upperarm', 'Forearm', 'Hand'].map(b => `${s}_${b}`)),
] as const

const text = (v: unknown) => typeof v === 'string' && /\S/.test(v)

export function isCharacterRow(data: Record<string, unknown>): boolean {
  if (data.kind === 'character' || data.character === true || data.new_npc === true) return true
  return (data.look === true || data.kind === 'look') && (text(data.npc) || text(data.character))
}

/** The sentence that refuses a character row off the shared skeleton, or null when it may be posted. */
export function characterRigRefusal(docId: string, data: Record<string, unknown>): string | null {
  if (!isCharacterRow(data)) return null
  const refuse = (why: string) =>
    `${docId}: a new character's row must name its rig and match the shared skeleton (${RIG_STANDARD}: Vesper A2 bone names, `
    + `core bones ${CORE_BONES.slice(0, 7).join(', ')} and L_/R_ Thigh, Calf, Foot, ToeBase, Clavicle, Upperarm, Forearm, Hand). ${why} `
    + 'A different route with the same floor is allowed only when `rig_exception` says what replaces the shared skeleton.'
  const prov = data.provenance as Record<string, unknown> | undefined
  const missing = ['concept_art', 'model_source', 'skeleton'].filter(k => !text(prov?.[k]))
  if (missing.length > 0)
    return refuse(`Its \`provenance\` lacks ${missing.join(', ')} (concept art, model source and skeleton are recorded per character).`)
  if (text(data.rig_exception)) return null
  const rig = data.rig
  if (!rig) return refuse('Its `rig` field is empty.')
  if (typeof rig === 'string') {
    return rig.trim() === RIG_STANDARD ? null : refuse(`The rig "${rig.trim()}" is not "${RIG_STANDARD}".`)
  }
  if (typeof rig === 'object' && !Array.isArray(rig)) {
    const bones = (rig as Record<string, unknown>).bones
    if (!Array.isArray(bones)) return refuse('Its `rig` object has no `bones` list.')
    const gone = CORE_BONES.filter(b => !bones.includes(b))
    return gone.length === 0 ? null : refuse(`Its rig lacks the bones ${gone.join(', ')}.`)
  }
  return refuse('Its `rig` is neither a standard name nor a bones list.')
}
