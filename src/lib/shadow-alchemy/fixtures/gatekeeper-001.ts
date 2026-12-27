import type { InhabitantFixture } from '../types'

/**
 * The Gatekeeper: a fictional, overextended protective perspective for the synthetic proof. No player wrote this and
 * it describes no real person. Roster: the Protector (`six-faces-council/council/daemons/daemons.yaml:7`).
 * Registry ids are research ids (`store:records/shadow-alchemy-bar-registry-001`), cited per line.
 * Step tags are a design choice (spec table), not canon.
 */
export const GATEKEEPER_001: InhabitantFixture = {
  id: 'gatekeeper-001',
  name: 'the Gatekeeper',
  roster: 'protector',
  fictional: true,
  // 002 The Guardians Are Allies; permission script after bigmind/DESIGN.md:31.
  greeting: 'May I speak to the Gatekeeper?',
  // A refusal is a complete answer (bigmind/DESIGN.md:102-114).
  refusal: 'The gate stays shut today. That is allowed.',
  compassion: [
    {
      id: 'receive-tired',
      movement: 'receive', // 031 Compassion Has Two Movements; 032 Care Does Not Require Correction
      player: 'You have held this gate a long time. That sounds tiring.',
      inhabitantAnswer: 'Nobody has said that before. Yes. I am tired.',
    },
    {
      id: 'receive-thanks',
      movement: 'receive', // 015 Protection Serves Aliveness
      player: 'Thank you for keeping people safe.',
      inhabitantAnswer: 'I did keep them safe. I would like that to be seen.',
    },
    {
      id: 'intervene-share',
      movement: 'intervene', // 040 Compassion Cultivates Conditions; 041 The Guardians Need Guardians
      player: 'What if someone else held the gate for an hour?',
      inhabitantAnswer: 'Someone might get hurt. But I would like to see the garden.',
    },
  ],
  quests: [
    {
      id: 'hand-the-gate',
      title: 'Hand the gate to one named ally for one hour and watch from the garden', // 047, 049, 050
      capacity: 'shared responsibility',
      bound: 'one hour, one ally, the Gatekeeper may take the gate back at any time',
    },
    {
      id: 'walk-the-wall',
      title: 'Walk the wall once with the gate left as it is', // 042 The Freedom to Be Unuseful
      capacity: 'rest without abandonment',
      bound: 'one walk; the gate is not changed',
    },
  ],
  tags: {
    encounter: { move: 'wake_up', operation: 'shaman' },
    permission: { move: 'wake_up', operation: 'shaman' },
    function: { move: 'open_up', operation: 'shaman' },
    desire: { move: 'open_up', operation: 'shaman' },
    ecology: { move: 'clean_up', operation: 'diplomat' },
    compassion: { move: 'clean_up', operation: 'diplomat' },
    reservation: { move: 'clean_up', operation: 'challenger' },
    evidence: { move: 'clean_up', operation: 'challenger' },
    // Grow Up here is a capacity move, never a level change (audit contradiction 1).
    quest_choice: { move: 'grow_up', operation: 'regent' },
    enact: { move: 'show_up', operation: 'regent' },
    return: { move: 'show_up', operation: 'regent' },
    harvest: { move: 'show_up', operation: 'sage' },
  },
  registry: ['002', '031', '040', '041', '044', '045', '046', '049', '050', '051', '060', '065'],
}
