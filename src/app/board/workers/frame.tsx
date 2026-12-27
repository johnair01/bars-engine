import type { ReactNode } from 'react'

/**
 * The page every worker screen sits in.
 * @ui-bible ui-aesthetic-sheet003-material-b  @ui-bible ui-aesthetic-sheet003-coherence-b
 */
export function WorkersFrame({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen px-4 py-6" style={{ background: 'var(--ui-bg)', color: 'var(--ui-ink)', fontFamily: 'var(--ui-body)' }}>
      <link rel="stylesheet" href="/ui/tokens.css" precedence="default" />
      <link rel="stylesheet" href="/ui/bible.css" precedence="default" />
      <div className="mx-auto flex max-w-xl flex-col gap-4">{children}</div>
    </main>
  )
}

export const onDay = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' })
export const times = (n: number) => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`
