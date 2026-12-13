import { GATEKEEPER_001 } from '@/lib/shadow-alchemy/fixtures/gatekeeper-001'
import type { DungeonFixture } from '../types'

/**
 * The Gatekeeper's dungeon: fictional, authored, owned by the Step 0 inhabitant. No player wrote it and it describes no
 * real person. Monster patterns are fiction after the Protector's roster aim
 * (`six-faces-council/council/daemons/daemons.yaml:7`); element pairings are a design choice, not a psychological claim
 * (`store:records/living-dungeon-magical-combat-001`, "game design mappings, not psychological claims").
 */
export const GATEKEEPER_DUNGEON_001: DungeonFixture = {
  id: 'gatekeeper-dungeon-001',
  owner: GATEKEEPER_001,
  monsters: {
    'latch-hound': {
      id: 'latch-hound',
      name: 'Latch Hound',
      pattern: 'keeps the gate shut', // LD-002 Patterns Can Become Playable Creatures
      element: 'metal',
      telegraph: 'lowers its head before it lunges',
      drops: ['Not every knock is a threat.', 'A gate can open and still be a gate.'], // LD-005
    },
    'bell-moth': {
      id: 'bell-moth',
      name: 'Bell Moth',
      pattern: 'rings at every sound',
      element: 'water',
      telegraph: 'folds its wings before it swoops',
      drops: ['Some sounds are only wind.', 'I can listen before I ring.'],
    },
  },
  path: [
    { id: 'gate', monster: 'latch-hound' },
    { id: 'wall', monster: 'bell-moth' },
    { id: 'keep', monster: null }, // the owner waits here: LD-004 The Boss Can Become the Teacher
  ],
  joins: true, // LD-013 Enrollment Transforms Adversaries into Allies; voluntary in the fiction
  summonChambers: 1, // LD-014 Summons Are Portable Intelligences; bounded
  registry: ['LD-001', 'LD-002', 'LD-003', 'LD-004', 'LD-005', 'LD-007', 'LD-013', 'LD-014', 'MC-013'],
}
