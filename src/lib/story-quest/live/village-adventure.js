// The village's own rules, with one change: the forest path is open during the orientation quest.
export * from '/live/patreon-village-3d/adventure.js?base';
import { initial, reduce as base } from '/live/patreon-village-3d/adventure.js?base';
export { initial };
export function reduce(s, a) { return a === 'forest' && s.zone === 'village' && !s.quest ? [{ ...s, met: [...s.met], zone: 'forest' }, ''] : base(s, a); }
