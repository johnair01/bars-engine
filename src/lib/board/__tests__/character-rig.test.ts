import { describe, expect, it } from 'vitest'
import { CORE_BONES, RIG_STANDARD, characterRigRefusal } from '../character-rig'

const prov = { concept_art: 'a.png', model_source: 'Tripo', skeleton: 'Tripo rig' }
describe('characterRigRefusal', () => {
  it('ignores rows that are not characters', () => {
    expect(characterRigRefusal('r1', { kind: 'questions' })).toBeNull()
  })
  it('refuses a character with no rig', () => {
    expect(characterRigRefusal('c1', { kind: 'character', provenance: prov })).toMatch(/rig/)
  })
  it('accepts the standard name and a full core bone list', () => {
    expect(characterRigRefusal('c1', { kind: 'character', rig: RIG_STANDARD, provenance: prov })).toBeNull()
    expect(characterRigRefusal('c1', { kind: 'character', rig: { bones: [...CORE_BONES] }, provenance: prov })).toBeNull()
  })
  it('refuses a rig whose bones differ', () => {
    expect(characterRigRefusal('c1', { kind: 'character', rig: { bones: ['mixamorig:Hips'] }, provenance: prov })).toMatch(/lacks the bones/)
    expect(characterRigRefusal('c1', { kind: 'character', rig: 'mixamo', provenance: prov })).toMatch(/not/)
  })
  it('allows a stated exception but still needs provenance', () => {
    expect(characterRigRefusal('c1', { kind: 'character', rig_exception: 'Blender Rigify, retargeted to the standard clips', provenance: prov })).toBeNull()
    expect(characterRigRefusal('c1', { kind: 'character', rig: RIG_STANDARD, provenance: { concept_art: 'a' } })).toMatch(/provenance/)
  })
  it('catches a look naming a new npc', () => {
    expect(characterRigRefusal('l1', { look: true, npc: 'Elder', provenance: prov })).toMatch(/rig/)
  })
})
