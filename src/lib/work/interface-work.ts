/**
 * @file Interface work names itself. A ticket whose title or brief is about something a player sees and presses is told to
 * follow and cite the UI Bible, whether or not the poster marked it (Wendell, 2026-12-25: "We didn't mark this as being
 * interface work so that's on me but we need to figure out a way to intelligently know we're doing this kind of work so
 * we don't keep reinventing the wheel or having to add it as a new refinement layer each time").
 *
 * This is the hint at the start of the work. What decides is the files: scripts/ui-bible.mjs reads the branch and fails a
 * new interface file that cites nothing, however its ticket was worded. It refuses nothing here and moves no lane.
 */
import bible from '@/lib/ui/ui-bible.json'

const WORDS = new RegExp(bible.words, 'i')
const CITES = /ui-aesthetic-|global-user-ui-bible/

export const isInterfaceWork = (title: string, brief = ''): boolean => WORDS.test(`${title}\n${brief}`)

// No line here may start with repo:, files:, done: or goal: (contract.ts reads those), nor use a word ticketKind sorts on.
export const UI_BIBLE_NOTE = [
  'UI Bible: this is interface work. In bars-engine, run `node scripts/ui-bible.mjs --brief` first, build from /ui/bible.css, and cite the rule in every file that makes or styles a control.',
  `The records are ${bible.rules.map((r) => r.id).join(', ')}; avoid ${bible.avoid.map((r) => r.id).join(', ')}.`,
].join('\n')

/** The brief a lane reads: with the UI Bible note when it is interface work that does not already name the records. */
export const withUiBible = (title: string, brief: string): string =>
  isInterfaceWork(title, brief) && !CITES.test(brief) ? `${brief}\n\n${UI_BIBLE_NOTE}` : brief
